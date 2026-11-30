/**
 * TossIt Anonymous Feedback Worker (Cloudflare Workers)
 *
 * Purpose:
 *   Accepts ONLY explicit, user-initiated feedback submissions (bug reports & feature ideas)
 *   from the TossIt app and forwards them as public GitHub Issues on `alexnguyen03/fast-share`.
 *
 * Privacy & Security Guarantees:
 *   - Never receives images, clipboard content, pairing keys, device names, or LAN addresses.
 *   - Never logs or forwards the sender's IP address to GitHub.
 *   - Uses a one-way SHA-256 hash of the IP solely for transient edge rate-limiting (5 req / 10 min).
 *   - Holds a fine-grained GitHub PAT (`GITHUB_TOKEN`) scoped ONLY to `Issues: Write` on this repo.
 */

export interface Env {
  GITHUB_TOKEN: string;
  GITHUB_REPO?: string; // defaults to "alexnguyen03/fast-share"
}

interface FeedbackPayload {
  category?: unknown;
  title?: unknown;
  body?: unknown;
  appVersion?: unknown;
  build?: unknown;
  platform?: unknown;
  locale?: unknown;
}

const MAX_TITLE = 120;
const MAX_BODY = 2000;
const RATE_LIMIT_MAX = 5;
const RATE_LIMIT_WINDOW_SEC = 600; // 10 minutes

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...CORS_HEADERS,
    },
  });
}

function cleanText(value: unknown, maxLen: number): string {
  if (typeof value !== "string") return "";
  return value.replace(/\r\n/g, "\n").trim().slice(0, maxLen);
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Transient per-IP rate limit using Cloudflare's edge cache (no persistent IP storage). */
async function checkRateLimit(request: Request): Promise<boolean> {
  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
  const bucket = Math.floor(Date.now() / (RATE_LIMIT_WINDOW_SEC * 1000));
  const keyHash = await sha256Hex(`${ip}:${bucket}`);
  const cacheKey = new Request(`https://rate-limit.tossit.internal/${keyHash}`);
  const cache = caches.default;

  const existing = await cache.match(cacheKey);
  const count = existing ? Number(await existing.text()) || 0 : 0;
  if (count >= RATE_LIMIT_MAX) {
    return false;
  }
  await cache.put(
    cacheKey,
    new Response(String(count + 1), {
      headers: { "Cache-Control": `max-age=${RATE_LIMIT_WINDOW_SEC}` },
    }),
  );
  return true;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (request.method === "GET" && url.pathname === "/") {
      return json({
        ok: true,
        service: "tossit-feedback",
        purpose: "Receives explicit, user-initiated anonymous feedback for TossIt only.",
        privacy:
          "Never receives images, clipboard data, pairing keys, or personal data. Source: https://github.com/alexnguyen03/fast-share/tree/main/feedback-worker",
      });
    }

    if (request.method !== "POST" || url.pathname !== "/feedback") {
      return json({ ok: false, error: "Not found" }, 404);
    }

    if (!env.GITHUB_TOKEN) {
      return json({ ok: false, error: "Feedback service is not configured" }, 503);
    }

    const allowed = await checkRateLimit(request);
    if (!allowed) {
      return json({ ok: false, error: "Too many submissions. Please try again later." }, 429);
    }

    let payload: FeedbackPayload;
    try {
      payload = (await request.json()) as FeedbackPayload;
    } catch {
      return json({ ok: false, error: "Invalid JSON payload" }, 400);
    }

    const category = payload.category === "idea" ? "idea" : "bug";
    const summary = cleanText(payload.title, MAX_TITLE);
    const details = cleanText(payload.body, MAX_BODY);

    if (!summary && !details) {
      return json({ ok: false, error: "Please enter a short summary or details." }, 400);
    }

    const appVersion = cleanText(payload.appVersion, 32) || "unknown";
    const build = cleanText(payload.build, 64) || "unknown";
    const platform = cleanText(payload.platform, 48) || "unknown";
    const locale = cleanText(payload.locale, 12) || "unknown";

    const prefix = category === "bug" ? "[Bug]" : "[Idea]";
    const issueTitle = `${prefix} ${summary || details.slice(0, 60)}`;
    const issueBody = [
      details || summary,
      "",
      "---",
      "_Submitted anonymously from TossIt in-app feedback (no personal data or IP collected)._",
      `- **App:** TossIt ${appVersion} (${build})`,
      `- **Platform:** ${platform}`,
      `- **Locale:** ${locale}`,
    ].join("\n");

    const repo = env.GITHUB_REPO || "alexnguyen03/fast-share";
    const ghRes = await fetch(`https://api.github.com/repos/${repo}/issues`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "TossIt-Feedback-Worker/1.0",
        "Content-Type": "application/json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      body: JSON.stringify({
        title: issueTitle,
        body: issueBody,
        labels: [category === "bug" ? "bug" : "enhancement", "anonymous-feedback"],
      }),
    });

    if (!ghRes.ok) {
      return json({ ok: false, error: "Could not create GitHub issue" }, 502);
    }

    const created = (await ghRes.json()) as { html_url?: string; number?: number };
    return json({ ok: true, issueUrl: created.html_url, number: created.number }, 201);
  },
};
