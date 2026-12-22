# TossIt Anonymous Feedback Worker

A tiny, open-source Cloudflare Worker that lets TossIt users submit bug reports and feature ideas **anonymously** (without needing a GitHub account) straight to GitHub Issues on `alexnguyen03/fast-share`.

## Privacy & Data Scope (For Users & Auditors)

> **This Worker is used exclusively to receive user-submitted feedback.** It is **never** contacted in the background, and it **never** touches your transfers, images, clipboard, or device identity.

| Sent when you click **Send anonymously** | **Never** sent or stored |
| --- | --- |
| Feedback category (`bug` or `idea`) | Images, screenshots, or clipboard text |
| Title & details you typed | Pairing keys, device names, Wi-Fi/LAN IPs |
| App version, build stamp, OS platform, UI locale | User accounts, cookies, analytics, or telemetry |

- **IP handling:** Cloudflare only sees your IP transiently to apply a 10-minute anti-spam rate limit (hashed with SHA-256 in edge cache). Your IP is **never logged** and **never forwarded** to GitHub.
- **Public auditability:** The complete Worker source code is in [`src/index.ts`](./src/index.ts).

## Deploy in 1 Minute

1. Create a **Fine-grained Personal Access Token** on GitHub:
   - Repository access: **Only select repositories** → `alexnguyen03/fast-share`
   - Repository permissions: **Issues: Read and write** (nothing else)
2. Deploy the Worker and store the token as an encrypted secret:
   ```bash
   cd feedback-worker
   npx wrangler login
   npx wrangler secret put GITHUB_TOKEN
   npx wrangler deploy
   ```
3. Copy your deployed URL (`https://tossit-feedback.alexnguyen03.workers.dev/feedback`) and optionally set it as a GitHub Repository Secret or Variable (`VITE_FEEDBACK_ENDPOINT`) or in `.env.local`:
   ```bash
   # .env.local (or GitHub Actions Secret/Variable: VITE_FEEDBACK_ENDPOINT)
   VITE_FEEDBACK_ENDPOINT=https://tossit-feedback.alexnguyen03.workers.dev/feedback
   ```
   Set `VITE_FEEDBACK_ENDPOINT=off` to disable anonymous submission and always open GitHub Issues directly.
