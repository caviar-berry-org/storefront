"use client";

import { useEffect } from "react";
import {
  attributionCookie,
  firstTouch,
  parseAttribution,
  readAttribution,
  serializeAttribution,
  type Attribution,
} from "@/domain/attribution";
import { useConsent } from "./consent/consent-provider";

const ninetyDays = 90 * 24 * 60 * 60;
const pendingKey = "ucb-src-pending";

let buffered: string | null = null;

function readPending() {
  try {
    return sessionStorage.getItem(pendingKey) ?? buffered;
  } catch {
    return buffered;
  }
}

function writePending(value: string) {
  buffered = value;
  try {
    sessionStorage.setItem(pendingKey, value);
  } catch {
    /* The buffer still serves this document. */
  }
}

function clearPending() {
  buffered = null;
  try {
    sessionStorage.removeItem(pendingKey);
  } catch {
    /* Nothing to clear without storage. */
  }
}

function readCookie() {
  const entry = document.cookie
    .split("; ")
    .find((part) => part.startsWith(`${attributionCookie}=`));
  return entry
    ? decodeURIComponent(entry.slice(attributionCookie.length + 1))
    : null;
}

function cookieAttributes() {
  return `Path=/; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
}

function writeCookie(value: Attribution) {
  document.cookie = `${attributionCookie}=${encodeURIComponent(
    serializeAttribution(value),
  )}; Max-Age=${ninetyDays}; ${cookieAttributes()}`;
}

function clearCookie() {
  document.cookie = `${attributionCookie}=; Max-Age=0; ${cookieAttributes()}`;
}

/**
 * Records which channel brought this visitor, once. First touch wins: a person
 * who arrives from Instagram and later returns through a search result is still
 * credited to Instagram.
 *
 * The marker is analytics data, so it is written only after consent. Until then
 * the landing channel waits in session storage and nothing leaves the browser;
 * a refusal clears the buffer and any marker left from before the banner.
 */
export function VisitAttribution() {
  const { analytics, decided } = useConsent();
  useEffect(() => {
    try {
      if (!analytics) {
        if (decided) {
          clearPending();
          if (readCookie()) clearCookie();
          return;
        }
        const landing = parseAttribution(location.search, Date.now());
        if (landing && !readPending())
          writePending(serializeAttribution(landing));
        return;
      }
      if (readAttribution(readCookie())) {
        clearPending();
        return;
      }
      const attribution = firstTouch(
        readPending(),
        location.search,
        Date.now(),
      );
      if (!attribution) return;
      writeCookie(attribution);
      clearPending();
    } catch {
      /* Blocked storage must never break the page. */
    }
  }, [analytics, decided]);
  return null;
}
