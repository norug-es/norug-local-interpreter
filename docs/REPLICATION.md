# Replication guide — NORUG Local Interpreter

Local voice interpreter: whisper.cpp (speech to text) + llama.cpp
`llama-server` (local LLM) + espeak (text to speech). Everything runs on
localhost; no cloud. Verified running on Termux (Android) on 2026-12-23
with three llama.cpp models; this guide replicates that setup on Termux
and on Windows (MSI).

## Models (not in Git — download and place them yourself)

| Model | Size (bytes) | SHA-256 | Role |
|---|---|---|---|
| `Qwen3-4B-Instruct-2507-Q4_K_M.gguf` | 2,497,281,120 | `3605803b982cb64aead44f6c1b2ae36e3acdb41d8e46c8a94c6533bc4c67e597` | Main LLM, port 8082 |
| `qwen2.5-1.5b-instruct-q4_k_m.gguf` | 1,117,320,736 | `6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e` | Light LLM, port 8081 (optional) |
| `ggml-small.bin` (whisper.cpp) | 487,601,967 | `1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b` | Speech to text |

Verify after download:

```bash
sha256sum Qwen3-4B-Instruct-2507-Q4_K_M.gguf qwen2.5-1.5b-instruct-q4_k_m.gguf ggml-small.bin
```

```powershell
Get-FileHash .\Qwen3-4B-Instruct-2507-Q4_K_M.gguf -Algorithm SHA256
```

Never commit model weights, `.env` files, API keys or key files to this
repository. It is public.

## Termux (Android)

Reference layout on the phone:

```text
~/norug-labs/models/Qwen3-4B-Instruct-2507-Q4_K_M.gguf
~/norug-labs/norug-local-interpreter/models/qwen2.5-1.5b-instruct-q4_k_m.gguf
~/norug-labs/engines/whisper.cpp/models/ggml-small.bin
~/llama.cpp/build/bin/llama-server
```

Start the main LLM (localhost only, API key of your choice):

```bash
~/llama.cpp/build/bin/llama-server \
  -m ~/norug-labs/models/Qwen3-4B-Instruct-2507-Q4_K_M.gguf \
  --host 127.0.0.1 --port 8082 -c 4096 --api-key "$LLAMA_API_KEY"
```

Optional light model:

```bash
~/llama.cpp/build/bin/llama-server \
  -m ~/norug-labs/norug-local-interpreter/models/qwen2.5-1.5b-instruct-q4_k_m.gguf \
  --host 127.0.0.1 --port 8081 -c 4096 --api-key "$LLAMA_API_KEY"
```

Then start the interpreter (whisper-server + interpreter + espeak TTS)
with the project script:

```bash
bash scripts/start-termux.sh
bash scripts/preflight.sh
```

Stop:

```bash
pkill -f interpreter.py
pkill -f "llama-server.*--port 8082"
pkill -f "llama-server.*--port 8081"
```

## Windows (MSI, PowerShell)

Prerequisites: Python 3, llama.cpp Windows build (`llama-server.exe`),
whisper.cpp Windows build with `ggml-small.bin`, espeak-ng.

```powershell
git clone https://github.com/norug-es/norug-local-interpreter.git
cd norug-local-interpreter
mkdir models
# Place Qwen3-4B-Instruct-2507-Q4_K_M.gguf in .\models\
# Place ggml-small.bin next to your whisper.cpp build
```

Start the LLM:

```powershell
$env:LLAMA_API_KEY = "choose-a-local-key"
.\llama-server.exe -m .\models\Qwen3-4B-Instruct-2507-Q4_K_M.gguf --host 127.0.0.1 --port 8082 -c 4096 --api-key $env:LLAMA_API_KEY
```

Start the interpreter in a second PowerShell window, pointing it at
`http://127.0.0.1:8082` (see `docs/API.es.md` for the exact options):

```powershell
python .\interpreter.py
```

Stop with Ctrl+C in each window. Keep every port on `127.0.0.1`; do not
expose 8081/8082 publicly.

## Verified reference (2026-12-23, Termux)

- `llama-server` 0.7.0-dev (build 1, commit 78a8ae1), same binary serving
  ports 8080 (Gemma, Context Keeper), 8081 (Qwen2.5-1.5B) and 8082
  (Qwen3-4B), all `/health` 200 on localhost.
- Interpreter connected to the 8082 LLM, whisper `ggml-small.bin` over a
  unix socket, espeak TTS. Full local voice loop, no cloud.
