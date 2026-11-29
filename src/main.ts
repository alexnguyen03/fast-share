import { api } from "./shared/commands";
import { setLocale } from "./shared/locales";
import type { PreviewRequest } from "./desktop/preview/preview";
import "./styles.css";

const root = document.querySelector<HTMLElement>("#app");

async function boot(): Promise<void> {
  if (!root) {
    return;
  }
  await api.getSettings().then((s) => setLocale(s.locale)).catch(() => {});
  // Set by the Rust side when it opens the full-screen preview window.
  const previewRequest = (window as { __FS_PREVIEW__?: PreviewRequest }).__FS_PREVIEW__;
  if (previewRequest) {
    // A borderless, always-on-top window must close on Esc even if the page fails to draw.
    window.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        void api.closeThisWindow();
      }
    });
    document.documentElement.classList.add("preview");
    const { mountPreview } = await import("./desktop/preview/preview");
    await mountPreview(root, previewRequest);
    return;
  }
  const surface = await api.surface();
  document.documentElement.classList.add(surface);
  if (surface === "phone") {
    const { mountPhone } = await import("./phone/send/send");
    await mountPhone(root);
    return;
  }
  const { mountDesktop } = await import("./desktop/history/history");
  await mountDesktop(root);
}

void boot();
