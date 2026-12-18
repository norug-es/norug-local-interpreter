"""Private AF_UNIX HTTP transport for a managed whisper-server child."""
from __future__ import annotations

import http.client
import io
import json
import os
import secrets
import shutil
import signal
import socket
import subprocess
import tempfile
import time
import wave
from pathlib import Path
from audio_profiles import adaptive_context

MAX_RESPONSE = 131072

class ResidentError(Exception):
    pass

class UnixHTTPConnection(http.client.HTTPConnection):
    def __init__(self, path, timeout):
        super().__init__("localhost", timeout=timeout)
        self.path = str(path)

    def connect(self):
        sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        try:
            sock.settimeout(self.timeout)
            sock.connect(self.path)
        except BaseException:
            sock.close()
            raise
        self.sock = sock

def wav_from_pcm(pcm):
    output = io.BytesIO()
    with wave.open(output, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(16000)
        w.writeframes(pcm)
    return output.getvalue()

def multipart(wav, language, context=0, neural_vad=False, quality=False):
    boundary = "norug-" + secrets.token_hex(18)
    chunks = []
    fields = {"language": language, "response_format": "verbose_json" if quality else "json", "translate": "false",
              "audio_ctx": str(context), "vad": "true" if neural_vad else "false"}  # reset both per turn
    for name, value in fields.items():
        chunks.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n'.encode())
    chunks.append(f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="input.wav"\r\nContent-Type: audio/wav\r\n\r\n'.encode())
    chunks.extend([wav, f"\r\n--{boundary}--\r\n".encode()])
    return b"".join(chunks), f"multipart/form-data; boundary={boundary}"

class ResidentWhisper:
    def __init__(self, executable, model, threads, timeout=180, convert=False, vad_model=""):
        self.executable = executable
        self.model = model
        self.threads = threads
        self.timeout = timeout
        self.convert = convert
        self.vad_model = vad_model
        self.temp = None
        self.socket_path = None
        self.proc = None

    @property
    def ready(self):
        return bool(self.proc is not None and self.proc.poll() is None and self.socket_path and self.socket_path.exists())

    def start(self):
        if self.proc is not None:
            raise ResidentError("El proceso Whisper ya fue iniciado.")
        exe = shutil.which(self.executable)
        if not exe or not Path(self.model).is_file():
            raise ResidentError("No se encontró whisper-server o el modelo.")
        if self.vad_model and not Path(self.vad_model).is_file():
            raise ResidentError("No se encontró el modelo local VAD.")
        # No TCP socket or public port. Private 0700 directory and child CWD.
        self.temp = tempfile.TemporaryDirectory(prefix="norug-stt-")
        os.chmod(self.temp.name, 0o700)
        self.socket_path = Path(self.temp.name) / "stt.sock"
        try:
            if len(os.fsencode(self.socket_path)) >= 104:
                raise ResidentError("Ruta de socket demasiado larga; configure TMPDIR privado más corto.")
            public_dir = Path(self.temp.name) / "public"
            public_dir.mkdir(mode=0o700)
            args = [str(Path(exe).resolve()), "--host", str(self.socket_path), "--public", str(public_dir),
                    "-m", str(Path(self.model).resolve()), "-t", str(self.threads), "-nt"]
            if self.convert:
                args.append("--convert")
            if self.vad_model:
                args.extend(["--vad-model", str(Path(self.vad_model).resolve())])
            self.proc = subprocess.Popen(args, cwd=self.temp.name, stdin=subprocess.DEVNULL,
                                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                         start_new_session=True)
            deadline = time.monotonic() + min(self.timeout, 90)
            while time.monotonic() < deadline:
                if self.proc.poll() is not None:
                    raise ResidentError(f"whisper-server terminó al arrancar (código {self.proc.returncode}). Compruebe --help y el modelo local.")
                if self.socket_path.exists():
                    conn = UnixHTTPConnection(self.socket_path, 0.75)
                    try:
                        conn.request("GET", "/")
                        r = conn.getresponse()
                        if r.status in (200, 404):
                            return
                    except (OSError, http.client.HTTPException):
                        pass
                    finally:
                        conn.close()
                time.sleep(0.2)
            raise ResidentError("whisper-server no respondió por el socket privado a tiempo.")
        except BaseException:
            self.close()
            raise

    def close(self):
        proc, self.proc = self.proc, None
        if proc is not None and proc.poll() is None:
            # Owned child process group only, never generic killall.
            try:
                os.killpg(proc.pid, signal.SIGTERM)
                proc.wait(timeout=4)
            except (ProcessLookupError, subprocess.TimeoutExpired):
                if proc.poll() is None:
                    try:
                        os.killpg(proc.pid, signal.SIGKILL)
                    except ProcessLookupError:
                        pass
                    proc.wait()
        if self.temp is not None:
            self.temp.cleanup()
            self.temp = None
        self.socket_path = None

    def transcribe(self, pcm, language, fast=False, *, context=None, neural_vad=False, quality=False):
        if not self.ready:
            raise ResidentError("Whisper residente no está disponible. Reinicie el intérprete.")
        ctx = (adaptive_context(len(pcm) / 32000) if fast else 0) if context is None else context
        if neural_vad and not self.vad_model:
            raise ResidentError("Configure un modelo VAD local antes de activar Silero.")
        body, content_type = multipart(wav_from_pcm(pcm), language, ctx, neural_vad, quality)
        conn = UnixHTTPConnection(self.socket_path, self.timeout)
        try:
            conn.request("POST", "/inference", body, {"Content-Type": content_type})
            res = conn.getresponse()
            raw = res.read(MAX_RESPONSE + 1)
            if res.status != 200:
                raise ResidentError(f"Whisper residente respondió HTTP {res.status}. Si falla al leer WAV, pruebe --whisper-convert.")
            if len(raw) > MAX_RESPONSE:
                raise ResidentError("Respuesta Whisper demasiado grande.")
            obj = json.loads(raw)
            text = obj["text"]
            if not isinstance(text, str) or "\x00" in text:
                raise ValueError("Invalid text")
            return (text.strip(), obj) if quality else text.strip()
        except (OSError, http.client.HTTPException, ValueError, KeyError, TypeError):
            raise ResidentError("Whisper residente devolvió una respuesta inválida o agotó el tiempo.") from None
        finally:
            conn.close()
