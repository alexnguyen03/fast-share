# Security policy

Fast Share sends end-to-end encrypted images and text directly between paired devices on the local network, or optionally through a stateless relay hosted by the user (`relay/`). There is no hosted service that decrypts or stores uploads.

## Report a vulnerability

Use [GitHub Security Advisories](https://github.com/alexnguyen03/fast-share/security/advisories/new) for this repository.

Please do not open a public issue for a vulnerability, and do not include real screenshots, tokens, or QR contents.

## What we care about

- A device that was never accepted pushing files or text onto a PC
- A reused or expired QR pairing payload, or SAS / Noise `XK` authentication bypass
- Path or archive tricks hidden in an uploaded image
- Plaintext or traffic leaving the local network to any unconfigured or untrusted relay
- Denial-of-service or unauthorized mailbox access in the self-hosted relay (`relay/`)

The phone app, the PC app, and the self-hosted relay are all in scope.

## Anonymous feedback worker & user privacy

TossIt remains **local-first with zero cloud transfers and zero background telemetry**.

When a build is configured with the optional Cloudflare Worker (`feedback-worker/`, via `VITE_FEEDBACK_ENDPOINT`), that endpoint is used **solely to receive explicit, user-initiated feedback** (bug reports and feature ideas) so users without a GitHub account can submit feedback anonymously into this repository's public GitHub Issues:

- **Never contacted automatically:** The app makes zero requests to the feedback Worker unless the user opens **Settings → Feedback & Bugs** and clicks **Send anonymously**.
- **Minimal, non-personal payload:** Only the category (`bug` / `idea`), title, message body typed by the user, app version, build stamp, OS platform, and UI locale are sent.
- **No personal or transfer data:** Images, screenshots, clipboard text, pairing keys, device names, and LAN addresses are **never** sent to the Worker.
- **No IP logging:** Cloudflare only hashes the requester's IP with SHA-256 transiently in edge cache for 10-minute anti-spam rate limiting; raw IP addresses are never logged or forwarded to GitHub.
- **Open for audit:** The exact Worker source code lives in [`feedback-worker/src/index.ts`](feedback-worker/src/index.ts).
