import * as React from "react";
import { Camera, ClipboardPaste, Image as ImageIcon, Smartphone } from "lucide-react";
import { useLocale } from "../../shared/locales";
import { cn } from "../../shared/lib/utils";
import { Button } from "../../shared/ui/button";
import { SettingsGroup } from "../settings-group";
import { Checkbox } from "../../shared/ui/checkbox";
import { Label } from "../../shared/ui/label";

type OverlayState = {
  enabled: boolean;
  side: "left" | "right";
  overlayPermission: boolean;
  running: boolean;
  openOnScreenshot: boolean;
  canPinTile?: boolean;
  adbEnabled?: boolean;
  xiaomi: boolean;
};

function readState(): OverlayState | null {
  try {
    const raw = window.__FAST_SHARE_ANDROID__?.getOverlayState?.();
    return raw ? (JSON.parse(raw) as OverlayState) : null;
  } catch {
    return null;
  }
}

/** Interactive mini-phone preview of the TossIt edge handle & slide-out Quick Capture sidebar. */
function SidebarDemo({
  side,
  enabled,
}: {
  side: "left" | "right";
  enabled: boolean;
}): React.JSX.Element {
  const en = useLocale();
  const [open, setOpen] = React.useState<boolean>(false);

  // Gently peek open once on mount so the user immediately sees how the sidebar works.
  React.useEffect(() => {
    const t1 = window.setTimeout(() => setOpen(true), 600);
    const t2 = window.setTimeout(() => setOpen(false), 2600);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [side]);

  const actions = [
    { Icon: Camera, label: en.quickCaptureDemoSnap },
    { Icon: ImageIcon, label: en.quickCaptureDemoLatest },
    { Icon: ClipboardPaste, label: en.quickCaptureDemoClip },
    { Icon: Smartphone, label: en.quickCaptureDemoOpen },
  ];

  const isLeft = side === "left";

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between text-[11px] text-muted-foreground">
        <span>{en.quickCaptureDemoLabel}</span>
        <button
          type="button"
          className="font-medium text-primary"
          onClick={() => setOpen((prev) => !prev)}
        >
          {open ? en.close : en.open}
        </button>
      </div>
      <div
        role="button"
        tabIndex={0}
        aria-label={en.quickCaptureDemoLabel}
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            setOpen((prev) => !prev);
          }
        }}
        className={cn(
          "relative h-44 w-full cursor-pointer overflow-hidden rounded-2xl border border-border/70 bg-background transition-opacity select-none",
          !enabled && "opacity-60",
        )}
      >
        {/* Fake app content behind the edge sidebar */}
        <div className="flex h-full flex-col gap-2.5 p-3.5">
          <div className="flex items-center justify-between">
            <div className="h-2.5 w-16 rounded-full bg-secondary" />
            <div className="flex gap-1">
              <div className="h-2 w-2 rounded-full bg-secondary" />
              <div className="h-2 w-2 rounded-full bg-secondary" />
            </div>
          </div>
          <div className="grid flex-1 grid-cols-2 gap-2">
            <div className="rounded-xl bg-muted/90" />
            <div className="flex flex-col gap-2">
              <div className="h-8 rounded-lg bg-muted/90" />
              <div className="flex-1 rounded-lg bg-muted/70" />
            </div>
          </div>
          <div className="h-2.5 w-2/3 rounded-full bg-secondary/80" />
        </div>

        {/* Dim backdrop when sidebar is open */}
        <div
          className={cn(
            "pointer-events-none absolute inset-0 bg-black/20 transition-opacity duration-200",
            open ? "opacity-100" : "opacity-0",
          )}
        />

        {/* Edge handle pill */}
        <div
          className={cn(
            "absolute top-1/2 flex h-14 w-2 -translate-y-1/2 items-center justify-center bg-primary transition-all duration-200",
            isLeft ? "left-0 rounded-r-full" : "right-0 rounded-l-full",
            open && "scale-y-75 opacity-0",
          )}
        />

        {/* Slide-out Quick Capture panel */}
        <div
          className={cn(
            "absolute top-2.5 bottom-2.5 flex w-40 flex-col justify-center gap-1 rounded-xl border border-border/60 bg-background/95 p-2 shadow-sm backdrop-blur-sm transition-transform duration-200 ease-out",
            isLeft ? "left-2" : "right-2",
            open
              ? "translate-x-0"
              : isLeft
                ? "-translate-x-[120%]"
                : "translate-x-[120%]",
          )}
        >
          {actions.map(({ Icon, label }) => (
            <div
              key={label}
              className="flex items-center gap-2 rounded-lg bg-muted/80 px-2 py-1.5 text-[11px] font-medium text-foreground"
            >
              <Icon className="h-3.5 w-3.5 shrink-0 text-primary" />
              <span className="truncate">{label}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Android only: the bridge is missing elsewhere, so this renders nothing. */
export function QuickCaptureCard(): React.JSX.Element | null {
  const en = useLocale();
  const [state, setState] = React.useState(readState);

  // Overlay and developer settings live in system settings: re-read when the user comes back.
  React.useEffect(() => {
    const refresh = () => setState(readState());
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

  if (!state) {
    return null;
  }
  const bridge = window.__FAST_SHARE_ANDROID__!;
  const update = (next: Partial<OverlayState>) => {
    const merged = { ...state, ...next };
    bridge.setOverlay(merged.enabled, merged.side);
    setState(readState() ?? merged);
  };

  return (
    <>
      <SettingsGroup label={en.quickCaptureSidebarTitle}>
        <div className="flex items-center justify-between gap-3">
          <div className="flex flex-col gap-0.5">
            <Label htmlFor="handle">{en.quickCaptureHandle}</Label>
            <span className="text-xs text-muted-foreground">
              {en.quickCaptureSidebarHint}
            </span>
          </div>
          <Checkbox
            id="handle"
            checked={state.enabled}
            onCheckedChange={(next) => update({ enabled: next === true })}
          />
        </div>

        <SidebarDemo side={state.side} enabled={state.enabled} />

        {state.enabled && (
          <div className="grid grid-cols-2 gap-1.5">
            {(["left", "right"] as const).map((side) => (
              <Button
                key={side}
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => update({ side })}
                className={cn(
                  "rounded-lg text-xs",
                  state.side === side
                    ? "bg-accent font-semibold text-accent-foreground"
                    : "bg-secondary/60 text-foreground",
                )}
              >
                {side === "left" ? en.handleSideLeft : en.handleSideRight}
              </Button>
            ))}
          </div>
        )}

        {state.enabled && !state.overlayPermission && (
          <div className="flex flex-col gap-2 text-xs text-muted-foreground">
            <p className="m-0">{en.quickCaptureSetup}</p>
            <Button
              type="button"
              size="sm"
              onClick={() => bridge.openOverlaySettings()}
            >
              {en.allowOverlayPermission}
            </Button>
          </div>
        )}

        {state.enabled && state.overlayPermission && !state.running && (
          <div className="flex flex-col gap-2 text-xs text-destructive">
            <p className="m-0">{en.quickCaptureNotRunning}</p>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => bridge.openAppInfo()}
            >
              {en.openAppInfo}
            </Button>
          </div>
        )}
      </SettingsGroup>

      <SettingsGroup label={en.quickCaptureAutoOpenTitle}>
        <div className="flex items-center justify-between gap-3">
          <div className="flex flex-col gap-0.5">
            <Label htmlFor="openOnScreenshot">{en.openOnScreenshot}</Label>
            <span className="text-xs text-muted-foreground">
              {en.quickCaptureAutoOpenHint}
            </span>
          </div>
          <Checkbox
            id="openOnScreenshot"
            checked={state.openOnScreenshot}
            onCheckedChange={(next) => {
              bridge.setOpenOnScreenshot(next === true);
              setState(readState() ?? { ...state, openOnScreenshot: next === true });
            }}
          />
        </div>
      </SettingsGroup>

      <SettingsGroup label={en.quickCaptureTileTitle}>
        <p className="m-0 text-xs text-muted-foreground">{en.quickTileHint}</p>
        {state.canPinTile && bridge.requestQuickTile && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => bridge.requestQuickTile?.()}
          >
            {en.addQuickTile}
          </Button>
        )}
      </SettingsGroup>

      {(state.xiaomi || state.adbEnabled) && (
        <SettingsGroup label={en.quickCaptureSystemTitle}>
          {state.adbEnabled && (
            <div className="flex flex-col gap-2 rounded-lg bg-secondary/70 p-2.5 text-xs text-muted-foreground">
              <p className="m-0">{en.adbActiveWarning}</p>
              {bridge.openDeveloperSettings && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => bridge.openDeveloperSettings?.()}
                >
                  {en.openDeveloperOptions}
                </Button>
              )}
            </div>
          )}
          {state.xiaomi && (
            <div className="flex flex-col gap-2 text-xs text-muted-foreground">
              <p className="m-0">{en.quickCaptureXiaomi}</p>
              <div className="grid grid-cols-2 gap-1.5">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => bridge.openAutostart()}
                >
                  {en.openAutostart}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => bridge.openAppInfo()}
                >
                  {en.openAppInfo}
                </Button>
              </div>
            </div>
          )}
        </SettingsGroup>
      )}
    </>
  );
}
