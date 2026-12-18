#!/usr/bin/env bash
set -u
echo '=== NORUG LOCAL INTERPRETER / PREFLIGHT (read-only) ==='
uname -m
python --version 2>/dev/null || python3 --version 2>/dev/null || true
for tool in ffmpeg whisper-cli llama-server espeak espeak-ng termux-tts-speak; do
  if command -v "$tool" >/dev/null 2>&1; then printf '[OK] %s: %s\n' "$tool" "$(command -v "$tool")"; else printf '[CHECK] %s (not on PATH)\n' "$tool"; fi
done
if [ -n "${NORUG_WHISPER_BIN:-}" ]; then [ -x "$NORUG_WHISPER_BIN" ] && echo '[OK] configured Whisper binary' || echo '[CHECK] configured Whisper binary missing'; fi
if [ -n "${NORUG_WHISPER_MODEL:-}" ]; then [ -f "$NORUG_WHISPER_MODEL" ] && echo '[OK] configured Whisper model' || echo '[CHECK] configured Whisper model missing'; fi
echo '=== available storage ==='
df -h "$HOME"
echo '=== RAM (if accessible) ==='
head -n 3 /proc/meminfo 2>/dev/null || true
echo 'No downloads, updates, or changes made.'
