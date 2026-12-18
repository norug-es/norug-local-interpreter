# Security policy

This project is alpha software, not a hardened public network service.

- Keep both HTTP services on loopback; never expose or forward their ports. Loopback is not a complete isolation boundary against other apps/processes.
- Use the per-session API token and an authenticated llama.cpp server. Do not place keys in source control, screenshots or issue descriptions.
- The API accepts bounded input, refuses remote destinations and executes tools with fixed argument lists. Treat decoded audio and model output as untrusted. Do not rely on these controls as a security certification.
- Browser capture requires explicit permission; optional diagnostic recordings are held in tab memory until discarded or downloaded. OS, browser and model-engine logging behavior is outside the app's complete control.
- Do not attach confidential audio, transcripts or keys to public issues. Report sensitive vulnerabilities privately through the repository's private vulnerability reporting if enabled; do not disclose exploit details publicly before remediation.
- Always verify the licenses, hashes and source of third-party models and binaries.
