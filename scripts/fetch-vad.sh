#!/usr/bin/env bash
# Explicit, checksum-pinned download of the optional local model. No installs/updates.
set -euo pipefail
umask 077
D="${NORUG_MODELS_DIR:-$HOME/norug-labs/models}"
mkdir -p "$D"
cd "$D"
F=ggml-silero-v5.1.2.bin
SHA=29940d98d42b91fbd05ce489f3ecf7c72f0a42f027e4875919a28fb4c04ea2cf
if [ ! -f "$F" ]; then
  curl -fL --retry 3 -C - -o "$F.part" "https://huggingface.co/ggml-org/whisper-vad/resolve/e5614ed76a5dd4b03fad5068c89efcd2617a9d1e/$F"
  printf '%s  %s\n' "$SHA" "$F.part" | sha256sum -c -
  mv "$F.part" "$F"
fi
printf '%s  %s\n' "$SHA" "$F" | sha256sum -c -
printf 'VAD local verificado: %s/%s\n' "$D" "$F"
