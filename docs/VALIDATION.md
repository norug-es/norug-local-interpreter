# Validation status / Estado de validación

**v0.1.0-alpha.7 — 2026-12-18. Experimental.**

- Previous Android laboratory: multilingual Whisper Small FP16 and Qwen3 4B Instruct Q4_K_M, CPU, four Whisper threads. English↔Spanish and offline eSpeak were exercised, but no systematic accuracy or battery study has been completed.
- Segmentation regression: controlled replay of one fragmented utterance, using concatenated diagnostic captures. The 700 ms pause emitted three turns; the default 1,500 ms pause emitted one. This is a segmentation test, not a production recognition or latency benchmark. Personal recordings are not distributed.
- Unit and simulated UI tests do not certify live microphone capture, model quality, IPC compatibility or security. Actual Whisper / llama.cpp inference is not used in the test suite. See CI or run the commands in README. Some AF_UNIX tests may skip in restricted environments.
- Remaining risks: incorrect ASR and translations, loss of short/quiet speech, false triggering by noise, forced splits at ~10 s, queue saturation, Android tab lifecycle, thermal throttling and model/version compatibility.
- Recognition scores are experimental and not calibrated confidence. When scores are unavailable, protected continuous mode requests manual review.
- A plain isolated integer is preserved without invoking the LLM; values inside phrases remain subject to model error.
- Android TTS is only offline if an installed engine/voice works offline.

**Next acceptance gate:** verify the same spoken invoice and a second meeting sentence in one turn, in both directions. Include silence, numbers and negations, and use the exact same WAV to compare Fast and Precision when an error is observed. No acceptance or deployment claim until device evidence is available.
