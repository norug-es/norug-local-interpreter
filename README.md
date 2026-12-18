<p align="center">
  <img src="assets/banner.gif" alt="NORUG Local Interpreter — animated voice-to-translation signal" width="100%">
</p>

<p align="center">
  <a href="README.md"><strong>English</strong></a> · <a href="README.es.md"><strong>Español</strong></a>
</p>

<p align="center">
  <img src="assets/badge-alpha.png" alt="Alpha.7">
  <a href="LICENSE"><img src="assets/badge-license.png" alt="MIT license"></a>
  <img src="assets/badge-platform.png" alt="Android ARM64 / Termux">
  <img src="assets/badge-inference.png" alt="Local inference">
</p>

# NORUG Local Interpreter

**Speak naturally. Keep your conversations on your device.**

An experimental, local-first voice interpreter for Android ARM64 / Termux. NORUG combines a lightweight browser interface, FFmpeg, whisper.cpp, a local llama.cpp translation model and optional offline speech synthesis. No cloud API keys or subscription are required for inference. Models and engines are installed separately; initial setup may need internet access.

> **Alpha, not a production translator.** It processes completed speech segments, not simultaneous word-by-word or full-duplex calls. Transcriptions and translations may be wrong. Always verify names, amounts, dates and negations.

[Features](#features) · [Architecture](#architecture) · [Quick start](#quick-start) · [Validation](#validation) · [Roadmap](#roadmap)

## Features

| Capability | What it does |
|---|---|
| Continuous conversation | Captures in the foreground, detects pauses and translates completed turns through a bounded queue. |
| Manual interpretation | Record, listen to the original audio, transcribe, correct, translate and read aloud. Also accepts supported audio files. |
| Three STT profiles | Fast, Balanced and Precision trade encoder context for latency. Accuracy depends on model and recording. |
| Pause controls | 0.7, 1.5 (default) or 2.2 seconds. Up to 600 ms of lead-in context. |
| Review mode | Request Whisper scores; uncertain or missing metadata routes the text to review before translation. |
| Optional VAD | Local Silero on completed turns; browser segmentation remains energy-based. |
| Offline voice | eSpeak playback; Android TTS is optional and its offline availability must be checked. |
| Diagnostics | Inspect stage times and optionally retain the last five WAVs in browser memory. |
| Language pairs | English, Spanish, French, Portuguese, Italian and German. English↔Spanish has been exercised; other pairs are not certified. |

## Architecture

```mermaid
flowchart LR
    A["Microphone / audio file"] --> B["Browser segmenter"]
    B --> C["Loopback Python API"]
    C --> D["FFmpeg · PCM 16 kHz"]
    D --> E["whisper.cpp · STT"]
    E --> F{"Review gate"}
    F -->|Needs review| G["Edit original text"]
    G --> H["Explicit translate"]
    F -->|Accepted| H
    H --> I["llama.cpp · translation"]
    I --> J["Text / optional eSpeak"]
```

All runtime inference requests stay on the device when using the documented local engines. Python uses the standard library; the resident Whisper process uses a private Unix socket. The HTTP API and the LLM server bind to loopback. The server serializes inference, and the foreground browser has up to three pending turns plus one active request. No audio or transcript is automatically saved to persistent storage. The optional diagnostic recordings are kept in the current tab until discarded or explicitly downloaded.

## Quick start

### 1 · Prerequisites

- Android ARM64 and a working [Termux](https://termux.dev/) environment.
- Python 3.10+ (development tested on modern Python), FFmpeg, Git, CMake, Clang, Make and curl.
- An already compiled whisper.cpp, a multilingual GGML model, an already running llama.cpp server and a compatible instruct GGUF model.
- eSpeak/eSpeak NG if you want voice; otherwise set `NORUG_TTS=off`.

```bash
pkg install python ffmpeg git clang cmake make curl
# Optional: pkg install espeak
```

Do not replace an existing engine or model that works. For a fresh build, follow the upstream [whisper.cpp instructions](https://github.com/ggml-org/whisper.cpp) and [llama.cpp Android guide](https://github.com/ggml-org/llama.cpp/blob/master/docs/android.md). Example Whisper build, only if not installed already:

```bash
mkdir -p "$HOME/norug-labs/engines"
cd "$HOME/norug-labs/engines"
git clone https://github.com/ggml-org/whisper.cpp.git
cd whisper.cpp
cmake -S . -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build --target whisper-cli whisper-server -j 2
bash models/download-ggml-model.sh small
```

Record the engine revision, model checksum and upstream license for reproducible deployments. Use a multilingual model, not an English-only `.en` checkpoint. A resident Whisper build must support Unix-socket listening and the required inference options; if it does not, use the CLI mode.

### 2 · Set up the LLM locally

Reuse your existing authenticated server if possible. For a fresh server, adjust the two paths below, verify the model's provenance and use an unused port. Do **not** bind to `0.0.0.0`.

```bash
LLAMA_BIN="$HOME/llama.cpp/build/bin/llama-server"
LLAMA_MODEL="$HOME/models/model.gguf"   # replace with your actual instruct GGUF
KEY_FILE="$HOME/.config/norug-local-interpreter/llama-key"

umask 077
mkdir -p "$(dirname "$KEY_FILE")"
if [ ! -s "$KEY_FILE" ]; then
  python -c 'import secrets; print(secrets.token_urlsafe(32))' > "$KEY_FILE"
fi
"$LLAMA_BIN" -m "$LLAMA_MODEL" --host 127.0.0.1 --port 8082 \
  --api-key-file "$KEY_FILE" --ctx-size 2048 -t 4
```

Keep this terminal running. See the [llama.cpp server documentation](https://github.com/ggml-org/llama.cpp/tree/master/tools/server). Never commit the key file.

### 3 · Launch NORUG

After downloading this repository, in its root:

```bash
bash scripts/preflight.sh
export NORUG_WHISPER_ROOT="$HOME/norug-labs/engines/whisper.cpp"
export NORUG_WHISPER_MODEL="$NORUG_WHISPER_ROOT/models/ggml-small.bin"
export NORUG_LLAMA_KEY_FILE="$HOME/.config/norug-local-interpreter/llama-key"
NORUG_THREADS=4 bash scripts/start-termux.sh --llama-port 8082 --profile fast
```

Open **http://127.0.0.1:8765**, enter the session token printed by the application, select source and target languages and start a conversation. Keep the tab visible and grant microphone access. Stop the Python app with Ctrl+C; it stops its own Whisper child, not your LLM server.

If using a legacy installation, the launcher can reuse the original key file outside this public source tree. Custom paths can be set via environment variables. CLI fallback:

```bash
NORUG_TTS=off bash scripts/start-termux.sh --cli --llama-port 8082
```

### 4 · Optional local VAD

An explicit, checksum-pinned download of the optional Silero GGML model is provided:

```bash
bash scripts/fetch-vad.sh
bash scripts/start-termux.sh --llama-port 8082 --profile fast \
  --vad-model "$HOME/norug-labs/models/ggml-silero-v5.1.2.bin"
```

Enable it in the UI for an isolated comparison. It is not a streaming neural VAD.

## Configuration & operation

| Environment variable | Purpose |
|---|---|
| `NORUG_WHISPER_ROOT` | Existing whisper.cpp checkout |
| `NORUG_WHISPER_MODEL` | GGML model file |
| `NORUG_WHISPER_BIN` / `NORUG_WHISPER_SERVER` | Explicit engine binary paths |
| `NORUG_LLAMA_KEY_FILE` | Private key file for running llama-server |
| `NORUG_LLAMA_PORT` | Local LLM port; launcher defaults to 8082 |
| `NORUG_THREADS` | Whisper thread count (default 4) |
| `NORUG_TTS` | `espeak` (default), `off` or `android` |

For continuous testing start with Fast, Normal sensitivity, Natural pause (1.5 s), Protected recognition and read-aloud off. Stay silent during the first second of calibration. Verify audio and source text before enabling automatic playback. Low recognition scores and no-speech scores are experimental signals, not calibrated confidence estimates. Short or quiet speech may be missed; a forced cut near 10 seconds may split long utterances.

The interface is currently Spanish; the documentation can be switched between English and Spanish using the links above. See [API documentation (Spanish)](docs/API.es.md), [security](SECURITY.md), and [limitations](docs/VALIDATION.md).

## Validation

```bash
python -m unittest discover -s tests -v
node --test tests/*.test.js
```

The Python suite uses FFmpeg and simulated engines; the JavaScript suite simulates browser capture, segmentation, the queue and playback. A controlled replay grouped a fragmented utterance from three segments into one after the pause change. Real Android tests remain open. See [validation status](docs/VALIDATION.md). **No production certification or guaranteed latency.**

## Roadmap

- [x] Local text/audio translation, manual review and optional TTS
- [x] Resident Whisper, adjustable profiles and continuous foreground segmentation
- [x] Protected recognition and opt-in diagnostic replay
- [ ] Validate natural speech, pauses, silence, amounts and negations across hardware
- [ ] Investigate remaining recognition errors with identical audio across profiles
- [ ] Measure latency and battery/thermal behavior; improve segmentation and quality gates
- [ ] Full bilingual UI and wider language-pair validation
- [ ] Evaluate streaming VAD and more natural offline TTS

Detailed continuation: [ROADMAP](docs/ROADMAP.md).

## Credits & license

The NORUG orchestration code and local UI are an independent implementation. MIT-licensed; see [LICENSE](LICENSE). Built around [whisper.cpp](https://github.com/ggml-org/whisper.cpp), [llama.cpp](https://github.com/ggml-org/llama.cpp), [FFmpeg](https://ffmpeg.org/), [eSpeak NG](https://github.com/espeak-ng/espeak-ng), and optional [Silero VAD](https://github.com/snakers4/silero-vad). Engine binaries, weights, third-party voices and their licenses are separate and are not redistributed here. Verify each component's applicable license before redistribution/commercial use.

<p align="center"><a href="README.es.md">Leer en español</a> · NORUG — Local AI Lab</p>
