"use client";

import { usePathname } from "next/navigation";
import { CookieNotice } from "./cookie-notice";
import {
  Suspense,
  useCallback,
  useState,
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
  type ConsentCategory,
} from "@/domain/consent";

/**
 * Client state only: reading `cookies()` in the storefront layout would opt
 * every page out of the hourly ISR cache.
 */
let memory: string | null = null;
let cookiesBlocked = false;
const listeners = new Set<() => void>();
let changes: BroadcastChannel | undefined;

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

export function getCurrentConsent() {
  return parseConsent(readSnapshot(), tracking.consentVersion);
}

function notify() {
  listeners.forEach((listener) => listener());
}

export function subscribeToConsent(listener: () => void) {
  if (!listeners.size) {
    try {
      if (typeof BroadcastChannel !== "undefined") {
        changes = new BroadcastChannel(consentCookie);
        changes.addEventListener("message", notify);
      }
    } catch {
      // Re-read the cookie on return if the browser blocks the channel.
    }
    document.addEventListener("visibilitychange", notify);
    window.addEventListener("pageshow", notify);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      document.removeEventListener("visibilitychange", notify);
      window.removeEventListener("pageshow", notify);
      changes?.close();
      changes = undefined;
    }
  };
}

function decide(analytics: boolean, marketing: boolean, purchase: boolean) {
  const value: Consent = {
    version: tracking.consentVersion,
    analytics,
    marketing,
    decidedAt: Date.now(),
    ...(analytics &&
      purchase && {
        purchaseGrant:
          getCurrentConsent()?.purchaseGrant ??
          crypto.randomUUID().replaceAll("-", ""),
      }),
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
  notify();
  if (!cookiesBlocked) changes?.postMessage(null);
}

type ConsentValue = {
  consent: Consent | null;
  decided: boolean;
  analytics: boolean;
  marketing: boolean;
  purchaseAvailable: boolean;
  open: (trigger: HTMLElement, view: "notice" | "settings") => void;
  save: (
    preferences: Record<ConsentCategory, boolean> & { purchase?: boolean },
  ) => void;
  accept: () => void;
  reject: () => void;
};

const ConsentContext = createContext<ConsentValue | null>(null);

export function ConsentProvider({
  children,
  purchaseAvailable = false,
}: {
  children: ReactNode;
  purchaseAvailable?: boolean;
}) {
  const raw = useSyncExternalStore(subscribeToConsent, readSnapshot, () => "");
  const consent = useMemo(
    () => parseConsent(raw, tracking.consentVersion),
    [raw],
  );
  const path = usePathname();
  const [request, setRequest] = useState<{
    path: string;
    raw: string;
    trigger: HTMLElement;
    view: "notice" | "settings";
  } | null>(null);
  if (request && (request.path !== path || request.raw !== raw))
    setRequest(null);
  const open = useCallback(
    (trigger: HTMLElement, view: "notice" | "settings") => {
      setRequest({ path, raw, trigger, view });
    },
    [path, raw],
  );
  const close = useCallback(() => setRequest(null), []);
  const value = useMemo(() => {
    const save: ConsentValue["save"] = ({ analytics, marketing, purchase }) => {
      close();
      decide(analytics, marketing, purchaseAvailable && purchase === true);
    };
    return {
      consent,
      decided: consent !== null,
      analytics: consent?.analytics === true,
      marketing: consent?.marketing === true,
      purchaseAvailable,
      open,
      save,
      accept: () =>
        save({
          analytics: true,
          marketing: true,
          purchase: Boolean(consent?.purchaseGrant),
        }),
      reject: () => save({ analytics: false, marketing: false }),
    };
  }, [consent, open, close, purchaseAvailable]);
  return (
    <ConsentContext.Provider value={value}>
      {children}
      <Suspense fallback={null}>
        <CookieNotice
          trigger={request?.trigger ?? null}
          preferences={request?.view === "settings"}
          close={close}
        />
      </Suspense>
    </ConsentContext.Provider>
  );
}

export function useConsent() {
  const value = useContext(ConsentContext);
  if (!value) throw new Error("ConsentProvider is required");
  return value;
}
