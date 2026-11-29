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
