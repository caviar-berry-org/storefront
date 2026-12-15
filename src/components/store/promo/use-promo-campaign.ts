"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CartCampaign } from "@/domain/cart";
import type { Locale } from "@/i18n/routing";

export function usePromoCampaign(
  initial: CartCampaign | undefined,
  locale: Locale,
) {
  const [snapshot, setSnapshot] = useState<{
    initial: CartCampaign;
    current: CartCampaign | null;
  }>();
  const [expired, setExpired] = useState(false);
  const offset = useRef<number | null>(null);
  const campaign =
    snapshot && snapshot.initial === initial ? snapshot.current : initial;
  const promoNow = useCallback(
    () =>
      offset.current !== null
        ? performance.now() + offset.current
        : initial?.managed
          ? initial.observedAt + performance.now()
          : Date.now(),
    [initial],
  );

  useEffect(() => {
    if (!initial?.managed) return;
    const original = initial;
    let request: AbortController | undefined;

    async function refresh() {
      if (document.hidden || request) return;
      const controller = new AbortController();
      request = controller;
      try {
        const response = await fetch(
          `/api/promo-sets/status?locale=${locale}`,
          {
            signal: AbortSignal.any([
              controller.signal,
              AbortSignal.timeout(5000),
            ]),
            cache: "no-store",
          },
        );
        if (!response.ok) return;
        const snapshot: { now: number; campaign: CartCampaign | null } =
          await response.json();
        if (controller.signal.aborted) return;
        offset.current = snapshot.now - performance.now();
        setSnapshot({ initial: original, current: snapshot.campaign });
      } catch {
        return;
      } finally {
        request = undefined;
      }
    }

    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) void refresh();
    };
    void refresh();
    window.addEventListener("pageshow", restored);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      request?.abort();
      window.removeEventListener("pageshow", restored);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [initial, locale]);

  useEffect(() => {
    if (!campaign) return;
    const { deadline } = campaign;
    let timer: number;
    const update = () => {
      clearTimeout(timer);
      const left = deadline - promoNow();
      setExpired(left <= 0);
      if (left > 0)
        timer = window.setTimeout(update, Math.min(left, 2147483647));
    };
    update();
    window.addEventListener("pageshow", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pageshow", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, [campaign, promoNow]);

  return { campaign, open: Boolean(campaign) && !expired, promoNow };
}
