"""IPC integration uses a fake server with real AF_UNIX sockets and FFmpeg."""
import io
import json
import os
import stat
import socket
import http.client
import threading
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch, PropertyMock, MagicMock
import interpreter as ni
from resident import ResidentWhisper, ResidentError, adaptive_context, multipart, wav_from_pcm, UnixHTTPConnection
from test_interpreter import wav_bytes, MockLLM, running
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler

FAKE = r'''
import sys, socketserver, json
from http.server import BaseHTTPRequestHandler
from pathlib import Path
args = sys.argv
assert "-nc" not in args
assert Path(args[args.index("--public")+1]).is_dir()
path = args[args.index("--host")+1]
assert path.endswith(".sock")
count=0
class Handler(BaseHTTPRequestHandler):
    def log_message(self,*a):pass
    def do_GET(self):
        self.send_response(404);self.end_headers();self.wfile.write(b"ready")
    def do_POST(self):
        global count
        content=self.rfile.read(int(self.headers["Content-Length"]))
        assert b'name="language"\r\n\r\n' in content
        assert b'name="file"; filename="input.wav"' in content
        assert b'RIFF' in content
        count+=1
        status=200
        if b'\r\n\r\nde\r\n' in content:
            status=500
            result={"error":"mock"}
        elif b'\r\n\r\nit\r\n' in content:
            result={"text":""}
        elif b'\r\n\r\nfr\r\n' in content:
            result={"wrong":"schema"}
        else:
            result={"text":f"Turn {count}" + (" fast" if b'name="audio_ctx"\r\n\r\n0\r\n' not in content else "")}
        body=json.dumps(result).encode()
        self.send_response(status);self.send_header("Content-Length",str(len(body)));self.end_headers();self.wfile.write(body)
with socketserver.UnixStreamServer(path,Handler) as server:
    server.serve_forever()
'''

def unix_available():
    try:
        with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM):
            return True
    except OSError:
        return False

@unittest.skipUnless(unix_available(), "AF_UNIX blocked by execution environment; run on Termux")
class ResidentTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp=tempfile.TemporaryDirectory()
        path=Path(cls.temp.name)
        cls.bin=path/"whisper-server"
        cls.bin.write_text(f"#!{sys.executable}\n"+FAKE)
        cls.bin.chmod(0o700)
        cls.model=path/"model.bin";cls.model.write_bytes(b"mock")
        cls.llm=ThreadingHTTPServer(("127.0.0.1",0), MockLLM)
        running(cls.llm)
    @classmethod
    def tearDownClass(cls):
        cls.llm.shutdown();cls.llm.server_close()
        cls.temp.cleanup()
    def create(self,fast=False):
        e=ni.Engines(ni.Config(whisper_server=str(self.bin),whisper_model=str(self.model),
                                llama_port=self.llm.server_port, fast_context=fast,timeout=10))
        e.start()
        self.addCleanup(e.close)
        return e
    def test_context_bounds(self):
        self.assertEqual(adaptive_context(0),0)
        self.assertEqual(adaptive_context(13),0)
        self.assertGreaterEqual(adaptive_context(1),384)
        self.assertGreaterEqual(adaptive_context(12),600)
        self.assertLess(adaptive_context(12),1500)
    def test_private_socket_permissions(self):
        e=self.create()
        p=e.resident.socket_path
        self.assertTrue(p.is_socket())
        self.assertEqual(stat.S_IMODE(p.parent.stat().st_mode),0o700)
        self.assertTrue(e.status()["whisper_configured"])
    def test_repeated_calls_same_process(self):
        e=self.create()
        pid=e.resident.proc.pid
        self.assertEqual(e.transcribe(wav_bytes(),"es"),"Turn 1")
        self.assertEqual(e.transcribe(wav_bytes(),"en"),"Turn 2")
        self.assertEqual(e.resident.proc.pid,pid)
    def test_switch_profiles_same_child(self):
        e=self.create()
        pid=e.resident.proc.pid
        self.assertEqual(e.transcribe(wav_bytes(),"es",profile="fast"),"Turn 1 fast")
        self.assertEqual(e.transcribe(wav_bytes(),"es",profile="balanced"),"Turn 2 fast")
        self.assertEqual(e.transcribe(wav_bytes(),"es",profile="precision"),"Turn 3")
        self.assertEqual(e.resident.proc.pid,pid)
    def test_fast_profile(self):
        e=self.create(True)
        self.assertEqual(e.transcribe(wav_bytes(),"es"),"Turn 1 fast")
        self.assertEqual(e.stt_backend(),"resident-fast")
    def test_long_file_no_fast_context(self):
        e=self.create(True)
        self.assertEqual(e.transcribe(wav_bytes(seconds=13),"es"),"Turn 1")
    def test_resident_two_stages_and_metrics(self):
        e=self.create()
        MockLLM.mode="normal"
        result=e.interpret(src="es",dst="en",audio=wav_bytes())
        self.assertEqual(result["original"],"Turn 1")
        self.assertEqual(result["translation"],"Hello, how are you?")
        self.assertEqual(result["stt_backend"],"resident")
        self.assertEqual(result["timings_ms"]["duration_ms"],400)
        for key in ["decode","recognition","stt","translation","total"]:
            self.assertGreaterEqual(result["timings_ms"][key],0)
    def test_invalid_engine_status(self):
        e=self.create()
        with self.assertRaises(ni.Fault) as ctx:e.transcribe(wav_bytes(),"de")
        self.assertEqual(ctx.exception.code,"WHISPER_RESIDENT_FAILURE")
    def test_no_speech_rejected(self):
        e=self.create()
        with self.assertRaises(ni.Fault) as ctx:e.transcribe(wav_bytes(),"it")
        self.assertEqual(ctx.exception.code,"NO_SPEECH")
    def test_invalid_response_schema(self):
        e=self.create()
        with self.assertRaises(ni.Fault) as ctx:e.transcribe(wav_bytes(),"fr")
        self.assertEqual(ctx.exception.code,"WHISPER_RESIDENT_FAILURE")
    def test_normal_shutdown(self):
        e=self.create(); proc=e.resident.proc; sock=e.resident.socket_path
        e.close()
        self.assertIsNotNone(proc.poll())
        self.assertFalse(sock.exists())
        self.assertFalse(e.status()["whisper_configured"])
    def test_startup_error_no_child_leak(self):
        e=ResidentWhisper(str(self.bin),"/absent",4)
        with self.assertRaises(ResidentError):e.start()
        self.assertIsNone(e.proc)
        self.assertIsNone(e.socket_path)
    def test_multipart_wav_and_language(self):
        body,ct=multipart(wav_from_pcm(b"\x00\x01"*16000),"en",384)
        self.assertIn(b'name="audio_ctx"\r\n\r\n384',body)
        self.assertIn(b'name="language"\r\n\r\nen',body)
        self.assertIn("boundary=norug-",ct)



class StubHTTP(BaseHTTPRequestHandler):
    def log_message(self,*a):pass
    def do_POST(self):
        content=self.rfile.read(int(self.headers["Content-Length"]))
        if b'name="language"\r\n\r\nes' not in content or b'RIFF' not in content:
            self.send_response(400);self.end_headers();return
        mode=self.server.mode
        if mode=="failure":
            self.send_response(500);self.end_headers();return
        output={"text":"hola rápido" if b'name="audio_ctx"\r\n\r\n0\r\n' not in content else "hola"}
        if mode=="invalid":output={"other":"field"}
        if mode=="empty":output={"text":""}
        raw=json.dumps(output).encode()
        self.send_response(200);self.send_header("Content-Length",str(len(raw)));self.end_headers();self.wfile.write(raw)

class ProtocolTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.http=ThreadingHTTPServer(("127.0.0.1",0),StubHTTP)
        running(cls.http)
    @classmethod
    def tearDownClass(cls):
        cls.http.shutdown();cls.http.server_close()
    def setUp(self):
        self.http.mode="ok"
        self.resident=ResidentWhisper("binary","model",4)
        self.available=patch.object(ResidentWhisper,"ready",new_callable=PropertyMock,return_value=True)
        self.available.start()
        self.addCleanup(self.available.stop)
        self.conn=patch("resident.UnixHTTPConnection",side_effect=lambda path, timeout:http.client.HTTPConnection("127.0.0.1",self.http.server_port,timeout=timeout))
        self.conn.start()
        self.addCleanup(self.conn.stop)
    def test_protocol_full_context(self):
        self.assertEqual(self.resident.transcribe(b"\x01\x00"*16000,"es"),"hola")
    def test_switch_fast_balanced_precision(self):
        pcm=b"\x01\x00"*16000
        self.assertEqual(self.resident.transcribe(pcm,"es",context=384),"hola rápido")
        self.assertEqual(self.resident.transcribe(pcm,"es",context=768),"hola rápido")
        self.assertEqual(self.resident.transcribe(pcm,"es",context=0),"hola")
    def test_protocol_fast_context(self):
        self.assertEqual(self.resident.transcribe(b"\x01\x00"*16000,"es",True),"hola rápido")
    def test_protocol_long_context(self):
        self.assertEqual(self.resident.transcribe(b"\x01\x00"*16000*13,"es",True),"hola")
    def test_protocol_invalid_response(self):
        self.http.mode="invalid"
        with self.assertRaises(ResidentError):self.resident.transcribe(b"\x01\x00"*16000,"es")
    def test_protocol_non_200(self):
        self.http.mode="failure"
        with self.assertRaises(ResidentError):self.resident.transcribe(b"\x01\x00"*16000,"es")
    def test_protocol_empty_response(self):
        self.http.mode="empty"
        self.assertEqual(self.resident.transcribe(b"\x01\x00"*16000,"es"),"")

class IndependentTests(unittest.TestCase):
    def test_unix_transport_uses_no_tcp(self):
        with patch("resident.socket.socket") as make:
            conn=UnixHTTPConnection("/private/stt.sock",5)
            conn.connect()
            make.assert_called_once_with(socket.AF_UNIX,socket.SOCK_STREAM)
            make.return_value.connect.assert_called_once_with("/private/stt.sock")
            make.return_value.settimeout.assert_called_once_with(5)
    def test_context_bounds(self):
        self.assertEqual(adaptive_context(13),0)
        self.assertEqual(adaptive_context(0),0)
        self.assertGreaterEqual(adaptive_context(12),600)
        self.assertLess(adaptive_context(12),1500)
    def test_cli_fast_context(self):
        from test_interpreter import Tests
        Tests.setUpClass()
        try:
            e=ni.Engines(ni.Config(whisper=str(Tests.fake),whisper_model=str(Tests.model),fast_context=True))
            self.assertEqual(e.transcribe(wav_bytes(),"es"),"Hola, ¿cómo estás?")
            self.assertEqual(e.stt_backend(),"cli-fast")
            with patch("interpreter.run",side_effect=[b"\x01\x00"*16000,b""]) as run:
                with self.assertRaises(ni.Fault):e.transcribe(b"audio","es")
                args=run.call_args.args[0]
                self.assertIn("-ac",args)
                self.assertEqual(args[args.index("-ac")+1],"384")
        finally:Tests.tearDownClass()
    def test_multipart_wav_language(self):
        body,ct=multipart(wav_from_pcm(b"\x00\x01"*16000),"en",384)
        self.assertIn(b'name="audio_ctx"\r\n\r\n384',body)
        self.assertIn(b'name="language"\r\n\r\nen',body)
        self.assertIn("boundary=norug-",ct)
    def test_startup_error_no_child_leak(self):
        e=ResidentWhisper("/bogus/binary","/absent",4)
        with self.assertRaises(ResidentError):e.start()
        self.assertIsNone(e.proc)
        self.assertIsNone(e.socket_path)
    def test_managed_child_lifecycle(self):
        with tempfile.TemporaryDirectory() as d:
            model=Path(d)/"model.bin";model.touch()
            fake=MagicMock()
            fake.poll.return_value=None
            fake.pid=123456
            # This creates the readiness marker only; no real sockets are opened.
            def spawn(args,**kwargs):
                path=Path(args[args.index("--host")+1])
                path.touch()
                return fake
            with patch("resident.subprocess.Popen",side_effect=spawn) as popen, patch("resident.UnixHTTPConnection") as conn, patch("resident.os.killpg") as kill:
                conn.return_value.getresponse.return_value.status=404
                e=ResidentWhisper(sys.executable,str(model),4)
                e.start()
                self.assertEqual(stat.S_IMODE(e.socket_path.parent.stat().st_mode),0o700)
                socket_path=e.socket_path
                args=popen.call_args.args[0]
                self.assertEqual(args[args.index("--host")+1],str(socket_path))
                self.assertNotIn("-nc",args)
                public=Path(args[args.index("--public")+1])
                self.assertEqual(public.parent,socket_path.parent)
                self.assertEqual(list(public.iterdir()),[])
                self.assertTrue(popen.call_args.kwargs["start_new_session"])
                e.close()
                kill.assert_called_once()
                self.assertFalse(socket_path.exists())

if __name__=="__main__":unittest.main()
