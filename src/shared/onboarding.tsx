import * as React from "react";
import { Compass, Laptop, QrCode, Send, Settings as SettingsIcon, Sparkles, X } from "lucide-react";
import { cn } from "./lib/utils";
import { useLocale } from "./locales";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./ui/dialog";

const ONBOARDING_KEY = "tossit.onboarding.v1";

type GuideMode = "idle" | "onboarding" | "tour";

let mode: GuideMode = "idle";
let tourStep = 0;
let initialized = false;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) {
    listener();
  }
}

function readSeen(): boolean {
  try {
    return localStorage.getItem(ONBOARDING_KEY) === "1";
  } catch {
    return true;
  }
}

function markSeen(): void {
  try {
    localStorage.setItem(ONBOARDING_KEY, "1");
  } catch {
    // ignore storage failures
  }
}

export function ensureOnboardingChecked(): void {
  if (initialized) {
    return;
  }
  initialized = true;
  if (!readSeen()) {
    mode = "onboarding";
    notify();
  }
}

export function startOnboarding(): void {
  mode = "onboarding";
  tourStep = 0;
  notify();
}

export function startTour(): void {
  markSeen();
  mode = "tour";
  tourStep = 0;
  notify();
}

function finishGuide(): void {
  markSeen();
  mode = "idle";
  tourStep = 0;
  notify();
}

function setStep(next: number): void {
  tourStep = next;
  notify();
}

function useGuideState(): { mode: GuideMode; step: number } {
  const [, force] = React.useReducer((x: number) => x + 1, 0);
  React.useEffect(() => {
    listeners.add(force);
    return () => {
      listeners.delete(force);
    };
  }, []);
  return { mode, step: tourStep };
}

const SLIDE_ICONS = [Send, QrCode, Sparkles] as const;
const PHONE_TOUR_ICONS = [Send, Laptop, SettingsIcon] as const;
const DESKTOP_TOUR_ICONS = [Sparkles, QrCode, SettingsIcon] as const;

export function OnboardingAndTour({
  surface,
  onTourStepChange,
}: {
  surface: "desktop" | "phone";
  onTourStepChange?: (stepIndex: number) => void;
}): React.JSX.Element | null {
  const en = useLocale();
  const state = useGuideState();
  const [slide, setSlide] = React.useState(0);

  React.useEffect(() => {
    ensureOnboardingChecked();
  }, []);

  React.useEffect(() => {
    if (state.mode === "onboarding") {
      setSlide(0);
    }
  }, [state.mode]);

  const onStepRef = React.useRef(onTourStepChange);
  onStepRef.current = onTourStepChange;

  React.useEffect(() => {
    if (state.mode === "tour") {
      onStepRef.current?.(state.step);
    }
  }, [state.mode, state.step]);

  if (state.mode === "onboarding") {
    const slides = en.onboardingSlides;
    const current = slides[slide] ?? slides[0];
    const Icon = SLIDE_ICONS[slide] ?? Send;
    const isLast = slide === slides.length - 1;

    return (
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open) {
            finishGuide();
          }
        }}
      >
        <DialogContent className="gap-4">
          <div className="flex flex-col items-center gap-3 pt-2 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-accent text-primary">
              <Icon className="h-7 w-7" />
            </div>
            <DialogTitle className="text-lg">{current.title}</DialogTitle>
            <DialogDescription className="text-sm leading-relaxed">
              {current.body}
            </DialogDescription>
          </div>

          <div className="flex items-center justify-center gap-1.5">
            {slides.map((_, index) => (
              <button
                key={index}
                type="button"
                aria-label={`${index + 1}`}
                onClick={() => setSlide(index)}
                className={cn(
                  "h-2 rounded-full transition-all",
                  index === slide ? "w-6 bg-primary" : "w-2 bg-secondary",
                )}
              />
            ))}
          </div>

          {isLast ? (
            <div className="flex flex-col gap-2">
              <Button type="button" onClick={() => startTour()}>
                <Compass className="h-4 w-4" />
                <span>{en.onboardingTakeTour}</span>
              </Button>
              <Button type="button" variant="secondary" onClick={() => finishGuide()}>
                {en.onboardingStart}
              </Button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => (slide === 0 ? finishGuide() : setSlide(slide - 1))}
              >
                {slide === 0 ? en.onboardingSkip : en.onboardingBack}
              </Button>
              <Button type="button" size="sm" onClick={() => setSlide(slide + 1)}>
                {en.onboardingNext}
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    );
  }

  if (state.mode === "tour") {
    const steps = surface === "phone" ? en.phoneTourSteps : en.desktopTourSteps;
    const icons = surface === "phone" ? PHONE_TOUR_ICONS : DESKTOP_TOUR_ICONS;
    const clamped = Math.min(Math.max(state.step, 0), steps.length - 1);
    const current = steps[clamped];
    const Icon = icons[clamped] ?? Compass;
    const isLast = clamped === steps.length - 1;

    return (
      <div
        data-no-swipe
        className="pointer-events-none fixed inset-x-3 bottom-16 z-40 mx-auto flex max-w-[408px] justify-center"
      >
        <Card className="pointer-events-auto flex w-full flex-col gap-2.5 rounded-2xl border border-primary/30 bg-background/95 p-3.5 shadow-lg backdrop-blur-md">
          <div className="flex items-start gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-accent text-primary">
              <Icon className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-foreground">
                  {current.title}
                </span>
                <span className="text-[11px] font-medium text-muted-foreground">
                  {en.tourStepOf(clamped + 1, steps.length)}
                </span>
              </div>
              <p className="mt-0.5 mb-0 text-xs leading-relaxed text-muted-foreground">
                {current.body}
              </p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={en.close}
              className="-mt-1 -mr-1 h-7 w-7 shrink-0 rounded-full text-muted-foreground"
              onClick={() => finishGuide()}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
          <div className="flex items-center justify-between gap-2">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => (clamped === 0 ? finishGuide() : setStep(clamped - 1))}
            >
              {clamped === 0 ? en.onboardingSkip : en.onboardingBack}
            </Button>
            <Button
              type="button"
              size="xs"
              onClick={() => (isLast ? finishGuide() : setStep(clamped + 1))}
            >
              {isLast ? en.tourDone : en.onboardingNext}
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  return null;
}
