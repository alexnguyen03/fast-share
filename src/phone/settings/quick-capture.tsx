import * as React from "react";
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
    <SettingsGroup label={en.quickCapture}>
      <div className="flex items-center justify-between">
        <Label htmlFor="handle">{en.quickCaptureHandle}</Label>
        <Checkbox
          id="handle"
          checked={state.enabled}
          onCheckedChange={(next) => update({ enabled: next === true })}
        />
      </div>
      <div className="flex items-center justify-between">
        <Label htmlFor="openOnScreenshot">{en.openOnScreenshot}</Label>
        <Checkbox
          id="openOnScreenshot"
          checked={state.openOnScreenshot}
          onCheckedChange={(next) => {
            bridge.setOpenOnScreenshot(next === true);
            setState(readState() ?? { ...state, openOnScreenshot: next === true });
          }}
        />
      </div>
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
      <div className="flex flex-col gap-2 text-xs text-muted-foreground">
        <p className="m-0">{en.quickTileHint}</p>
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
      </div>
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
  );
}
