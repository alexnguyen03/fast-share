import * as React from "react";
import { en } from "./en";
import { vi } from "./vi";

export type AppLocale = "en" | "vi";

type Widen<T> = T extends string
  ? string
  : T extends (...args: infer A) => infer R
    ? (...args: A) => Widen<R>
    : T extends readonly (infer U)[]
      ? readonly Widen<U>[]
      : T extends object
        ? { readonly [K in keyof T]: Widen<T[K]> }
        : T;

export type LocaleStrings = Widen<typeof en>;

const LOCALES: Record<AppLocale, LocaleStrings> = { en, vi };

let currentLocale: AppLocale = "en";
const listeners = new Set<() => void>();

export function normalizeLocale(value: string | null | undefined): AppLocale {
  return value === "vi" ? "vi" : "en";
}

export function getLocale(): AppLocale {
  return currentLocale;
}

export function setLocale(next: string | null | undefined): void {
  const normalized = normalizeLocale(next);
  if (typeof document !== "undefined") {
    document.documentElement.lang = normalized;
  }
  if (normalized === currentLocale) {
    return;
  }
  currentLocale = normalized;
  for (const listener of listeners) {
    listener();
  }
}

export function t(): LocaleStrings {
  return LOCALES[currentLocale];
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useLocale(): LocaleStrings {
  const code = React.useSyncExternalStore(subscribe, getLocale, () => "en" as AppLocale);
  return LOCALES[code];
}
