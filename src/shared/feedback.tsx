import * as React from "react";
import { Bug, ExternalLink, Lightbulb, Loader2, MessageSquarePlus, Send } from "lucide-react";
import { buildLabel, BUILD } from "./build-info";
import { api } from "./commands";
import { cn } from "./lib/utils";
import { getLocale, useLocale } from "./locales";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./ui/dialog";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { showToast } from "./ui/toast";

const REPO_NEW_ISSUE = "https://github.com/alexnguyen03/fast-share/issues/new";

const DEFAULT_FEEDBACK_ENDPOINT =
  "https://tossit-feedback.alexnguyen03.workers.dev/feedback";

/**
 * Optional Cloudflare Worker endpoint (`feedback-worker/`) configurable at build time via
 * `VITE_FEEDBACK_ENDPOINT` (or set to `"off"` to always open GitHub Issues directly).
 * Only ever contacted when the user explicitly submits this form.
 */
const rawEndpoint = (
  (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_FEEDBACK_ENDPOINT ??
  DEFAULT_FEEDBACK_ENDPOINT
).trim();
const FEEDBACK_ENDPOINT = rawEndpoint.toLowerCase() === "off" ? "" : rawEndpoint;

type Category = "bug" | "idea";

function detectPlatform(surface: "desktop" | "phone"): string {
  if (surface === "phone") {
    if (typeof window !== "undefined" && window.__FAST_SHARE_ANDROID__) {
      return "Android";
    }
    if (typeof navigator !== "undefined" && /iPhone|iPad|iPod/i.test(navigator.userAgent)) {
      return "iOS";
    }
    return "Mobile";
  }
  if (typeof navigator !== "undefined") {
    const ua = navigator.userAgent;
    if (ua.includes("Windows")) return "Windows Desktop";
    if (ua.includes("Mac")) return "macOS Desktop";
    if (ua.includes("Linux")) return "Linux Desktop";
  }
  return "Desktop";
}

function buildIssueUrl(
  category: Category,
  summary: string,
  details: string,
  surface: "desktop" | "phone",
): string {
  const prefix = category === "bug" ? "[Bug] " : "[Idea] ";
  const title = summary.trim() ? `${prefix}${summary.trim()}` : prefix.trim();
  const label = category === "bug" ? "bug" : "enhancement";
  const envBlock = [
    "",
    "---",
    `**App:** TossIt ${BUILD.version} (${buildLabel()})`,
    `**Platform:** ${detectPlatform(surface)}`,
    `**Locale:** ${getLocale()}`,
  ].join("\n");
  const body = `${details.trim() || "(Describe here)"}\n${envBlock}`;

  const params = new URLSearchParams({
    labels: label,
    title,
    body,
  });
  return `${REPO_NEW_ISSUE}?${params.toString()}`;
}

export function FeedbackDialogButton({
  surface,
}: {
  surface: "desktop" | "phone";
}): React.JSX.Element {
  const en = useLocale();
  const [open, setOpen] = React.useState(false);
  const [category, setCategory] = React.useState<Category>("bug");
  const [summary, setSummary] = React.useState("");
  const [details, setDetails] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);

  const hasAnonymousEndpoint =
    FEEDBACK_ENDPOINT.startsWith("https://") && FEEDBACK_ENDPOINT.endsWith("/feedback");

  async function openOnGithub(): Promise<void> {
    const url = buildIssueUrl(category, summary, details, surface);
    try {
      await api.openFeedbackUrl(url);
      showToast(en.feedbackOpenedToast);
      setOpen(false);
      setSummary("");
      setDetails("");
    } catch (error) {
      showToast(error instanceof Error ? error.message : en.tossFailed, "destructive");
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!hasAnonymousEndpoint) {
      await openOnGithub();
      return;
    }
    if (!summary.trim() && !details.trim()) {
      return;
    }
    setSubmitting(true);
    try {
      await api.submitAnonymousFeedback(FEEDBACK_ENDPOINT, {
        category,
        title: summary.trim(),
        body: details.trim(),
        appVersion: BUILD.version,
        build: buildLabel(),
        platform: detectPlatform(surface),
        locale: getLocale(),
      });
      showToast(en.feedbackSentToast);
      setOpen(false);
      setSummary("");
      setDetails("");
    } catch (error) {
      showToast(error instanceof Error ? error.message : en.tossFailed, "destructive");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="w-full"
        onClick={() => setOpen(true)}
      >
        <MessageSquarePlus className="h-4 w-4" />
        <span>{en.feedbackButton}</span>
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <div className="pr-8">
            <DialogTitle>{en.feedbackTitle}</DialogTitle>
            <DialogDescription>{en.feedbackHint}</DialogDescription>
          </div>
          <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label>{en.feedbackCategoryLabel}</Label>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    ["bug", Bug, en.feedbackCategoryBug],
                    ["idea", Lightbulb, en.feedbackCategoryIdea],
                  ] as const
                ).map(([id, Icon, text]) => (
                  <Button
                    key={id}
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={submitting}
                    onClick={() => setCategory(id)}
                    className={cn(
                      "rounded-lg text-xs",
                      category === id
                        ? "bg-accent font-semibold text-accent-foreground"
                        : "bg-secondary/60 text-foreground",
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{text}</span>
                  </Button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="feedback-summary">{en.feedbackTitleLabel}</Label>
              <Input
                id="feedback-summary"
                type="text"
                maxLength={120}
                disabled={submitting}
                placeholder={en.feedbackTitlePlaceholder}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="feedback-details">{en.feedbackBodyLabel}</Label>
              <textarea
                id="feedback-details"
                rows={4}
                maxLength={2000}
                disabled={submitting}
                placeholder={en.feedbackBodyPlaceholder}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                className="block w-full resize-none rounded-lg border-0 bg-muted p-2.5 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
              />
            </div>

            <p className="m-0 text-[11px] leading-relaxed text-muted-foreground">
              {en.feedbackAutoInfo}
            </p>

            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant="ghost"
                disabled={submitting}
                onClick={() => setOpen(false)}
              >
                {en.cancel}
              </Button>
              <Button
                type="submit"
                disabled={
                  submitting || (hasAnonymousEndpoint && !summary.trim() && !details.trim())
                }
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>{en.feedbackSending}</span>
                  </>
                ) : hasAnonymousEndpoint ? (
                  <>
                    <Send className="h-4 w-4" />
                    <span>{en.feedbackSendAnonymous}</span>
                  </>
                ) : (
                  <>
                    <ExternalLink className="h-4 w-4" />
                    <span>{en.feedbackSubmit}</span>
                  </>
                )}
              </Button>
            </div>

            {hasAnonymousEndpoint ? (
              <button
                type="button"
                disabled={submitting}
                onClick={() => void openOnGithub()}
                className="self-center text-[11px] font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
              >
                {en.feedbackOpenGithubAlt}
              </button>
            ) : null}
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
