# Changelog

## 0.1.0-alpha.7 — 2026-12-18

First public-source candidate. Consolidates the working laboratory implementation, keeping only current code, documentation and tests.

- Local browser interpretation, text and audio inputs, manual correction and TTS.
- Whisper resident over private Unix socket, CLI fallback, selectable context profiles and optional Silero.
- Continuous foreground capture with bounded serial queue, protected recognition and recent-audio diagnostics.
- Configurable pause (0.7/1.5/2.2 s), longer lead-in, quiet tail overlap and consistent microphone filter selection.
- Unchanged isolated integers, score display and amount reminders.
- Public release: bilingual README, self-hosted animated banner, MIT license, configurable launcher, security notes and regression workflow.

Known limitations are documented in [VALIDATION](docs/VALIDATION.md). Live device acceptance remains pending.
