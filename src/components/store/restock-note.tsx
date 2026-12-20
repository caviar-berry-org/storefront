"use client";

import { useEffect, useState } from "react";
import { kyivDayStart } from "@/domain/analytics-window";
import { nextCalendarDate } from "@/domain/inquiry";
import { isPromoDate } from "@/domain/promo-campaign";
import { getTranslator } from "@/i18n";
import type { Locale } from "@/i18n/routing";
import styles from "./restock-note.module.css";

export function RestockNote({
  date,
  locale,
}: {
  date?: string;
  locale: Locale;
}) {
  const [visibleDate, setVisibleDate] = useState<string>();
  useEffect(() => {
    if (!isPromoDate(date)) return;
    const expiresAt = kyivDayStart(nextCalendarDate(date));
    let timer: number | undefined;
    function refresh() {
      window.clearTimeout(timer);
      const remaining = expiresAt - Date.now();
      setVisibleDate(remaining > 0 ? date : undefined);
      if (remaining > 0)
        timer = window.setTimeout(refresh, Math.min(remaining, 86400000));
    }
    refresh();
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("pageshow", refresh);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("pageshow", refresh);
    };
  }, [date]);

  if (!date || visibleDate !== date) return null;
  const formatted = new Intl.DateTimeFormat(
    locale === "ua" ? "uk-UA" : "en-GB",
    {
      day: "numeric",
      month: "long",
      timeZone: "UTC",
    },
  ).format(new Date(date + "T00:00:00Z"));
  return (
    <time className={styles.note} dateTime={date}>
      {getTranslator(locale)("catalog.expectedRestock", { date: formatted })}
    </time>
  );
}
