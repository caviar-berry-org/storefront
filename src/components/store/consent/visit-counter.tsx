"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { tracking } from "@/content/tracking";
import {
  validVisit,
  visitChoice,
  visitTimeout,
  type VisitUpdate,
} from "@/domain/consent-visits";
import {
  getCurrentConsent,
  subscribeToConsent,
  useConsent,
} from "./consent-provider";

const key = "ucb-visit-v" + tracking.consentVersion;
type Visit = { update: VisitUpdate; last: number; pending: boolean };

function current(now: number): Visit | undefined {
  const raw = sessionStorage.getItem(key);
  if (!raw) return;
  const value = JSON.parse(raw);
  if (
    value?.update &&
    validVisit(value.update) &&
    Number.isSafeInteger(value.last) &&
    now >= value.last &&
    now - value.last < visitTimeout
  )
    return value;
}

export function VisitCounter({ paths }: { paths: string[] }) {
  const path = usePathname();
  const { purchaseAvailable } = useConsent();
  useEffect(() => {
    if (
      location.origin !== tracking.google.origin ||
      !paths.includes(path) ||
      new URLSearchParams(location.search).has("static")
    )
      return;
    let lastActivity = 0;
    function record() {
      if (document.visibilityState !== "visible") return;
      try {
        const now = Date.now();
        lastActivity = now;
        const previous = current(now);
        const choice = visitChoice(getCurrentConsent(), purchaseAvailable);
        const changed = previous?.update.choice !== choice;
        const update: VisitUpdate = changed
          ? {
              nonce:
                previous?.update.nonce ??
                crypto.randomUUID().replaceAll("-", ""),
              choice,
              revision: (previous?.update.revision ?? -1) + 1,
            }
          : previous.update;
        const pending = changed || previous.pending;
        sessionStorage.setItem(
          key,
          JSON.stringify({ last: now, update, pending }),
        );
        if (!pending) return;
        void fetch("/api/consent-visits", {
          method: "POST",
          credentials: "omit",
          referrerPolicy: "no-referrer",
          keepalive: true,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(update),
        })
          .then((response) => {
            if (!response.ok) return;
            const latest = current(Date.now());
            if (
              latest?.update.nonce === update.nonce &&
              latest.update.revision === update.revision
            )
              sessionStorage.setItem(
                key,
                JSON.stringify({ ...latest, pending: false }),
              );
          })
          .catch(() => {});
      } catch {
        // Skip the sample if tab storage is unavailable.
      }
    }
    function activity() {
      if (Date.now() - lastActivity >= 15000) record();
    }
    record();
    const unsubscribe = subscribeToConsent(record);
    const events = ["pointerdown", "keydown", "scroll"] as const;
    for (const event of events)
      window.addEventListener(event, activity, { passive: true });
    return () => {
      unsubscribe();
      for (const event of events) window.removeEventListener(event, activity);
    };
  }, [path, paths, purchaseAvailable]);
  return null;
}
