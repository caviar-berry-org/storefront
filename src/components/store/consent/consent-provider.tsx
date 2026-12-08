"use client";

import {
  createContext,
  useContext,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { tracking } from "@/content/tracking";
import {
  consentCookie,
  consentMaxAge,
  parseConsent,
  serializeConsent,
  type Consent,
} from "@/domain/consent";

/**
 * Client state only: reading `cookies()` in the storefront layout would opt
 * every page out of the hourly ISR cache.
 */
let memory: string | null = null;
let cookiesBlocked = false;
const listeners = new Set<() => void>();

function readCookie() {
  try {
    const entry = document.cookie
      .split("; ")
      .find((part) => part.startsWith(`${consentCookie}=`));
    return entry
      ? decodeURIComponent(entry.slice(consentCookie.length + 1))
      : null;
  } catch {
    return null;
  }
}

function readSnapshot() {
  return (cookiesBlocked ? memory : readCookie()) ?? "";
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  // No event reports another tab writing the cookie; re-read on return instead.
  document.addEventListener("visibilitychange", listener);
  return () => {
    listeners.delete(listener);
    document.removeEventListener("visibilitychange", listener);
  };
}

function decide(analytics: boolean, marketing: boolean) {
  const value: Consent = {
    version: tracking.consentVersion,
    analytics,
    marketing,
    decidedAt: Date.now(),
  };
  const raw = serializeConsent(value);
  try {
    const secure = location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${consentCookie}=${encodeURIComponent(raw)}; Path=/; Max-Age=${consentMaxAge}; SameSite=Lax${secure}`;
    cookiesBlocked = readCookie() !== raw;
  } catch {
    cookiesBlocked = true;
  }
  memory = raw;
  listeners.forEach((listener) => listener());
}

const accept = () => decide(true, true);
const reject = () => decide(false, false);

type ConsentValue = {
  consent: Consent | null;
  decided: boolean;
  analytics: boolean;
  marketing: boolean;
  accept: () => void;
  reject: () => void;
};

const ConsentContext = createContext<ConsentValue | null>(null);

export function ConsentProvider({ children }: { children: ReactNode }) {
  const raw = useSyncExternalStore(subscribe, readSnapshot, () => "");
  const consent = useMemo(
    () => parseConsent(raw, tracking.consentVersion),
    [raw],
  );
  const value = useMemo(
    () => ({
      consent,
      decided: consent !== null,
      analytics: consent?.analytics === true,
      marketing: consent?.marketing === true,
      accept,
      reject,
    }),
    [consent],
  );
  return (
    <ConsentContext.Provider value={value}>{children}</ConsentContext.Provider>
  );
}

export function useConsent() {
  const value = useContext(ConsentContext);
  if (!value) throw new Error("ConsentProvider is required");
  return value;
}
