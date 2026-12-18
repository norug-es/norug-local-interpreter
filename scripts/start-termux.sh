#!/usr/bin/env bash
# Explicitly configured local engines; never downloads or starts llama-server.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WHISPER_ROOT="${NORUG_WHISPER_ROOT:-$HOME/norug-labs/engines/whisper.cpp}"
MODEL="${NORUG_WHISPER_MODEL:-$WHISPER_ROOT/models/ggml-small.bin}"
if [ ! -f "$MODEL" ]; then
  echo "ERROR: configure NORUG_WHISPER_MODEL; no automatic downloads." >&2; exit 1
fi
if [ -z "${NORUG_LLAMA_KEY:-}" ]; then
  KEY_FILE="${NORUG_LLAMA_KEY_FILE:-$HOME/.config/norug-local-interpreter/llama-key}"
  if [ -z "${NORUG_LLAMA_KEY_FILE:-}" ] && [ ! -s "$KEY_FILE" ]; then
    KEY_FILE="$HOME/norug-labs/norug-local-interpreter/.llama-key"
  fi
  if [ ! -s "$KEY_FILE" ]; then
    echo "ERROR: configure NORUG_LLAMA_KEY_FILE with the running llama-server key." >&2; exit 1
  fi
  export NORUG_LLAMA_KEY="$(cat "$KEY_FILE")"
fi
export NORUG_WHISPER_MODEL="$MODEL"
export NORUG_WHISPER_BIN="${NORUG_WHISPER_BIN:-$WHISPER_ROOT/build/bin/whisper-cli}"
if [ "${1:-}" = "--cli" ]; then
  shift; unset NORUG_WHISPER_SERVER
  command -v "$NORUG_WHISPER_BIN" >/dev/null || { echo "ERROR: whisper-cli missing." >&2; exit 1; }
else
  export NORUG_WHISPER_SERVER="${NORUG_WHISPER_SERVER:-$WHISPER_ROOT/build/bin/whisper-server}"
  command -v "$NORUG_WHISPER_SERVER" >/dev/null || { echo "ERROR: compile whisper-server or set NORUG_WHISPER_SERVER." >&2; exit 1; }
fi
cd "$ROOT"
exec python interpreter.py --tts "${NORUG_TTS:-espeak}" --threads "${NORUG_THREADS:-4}" --llama-port "${NORUG_LLAMA_PORT:-8082}" "$@"
