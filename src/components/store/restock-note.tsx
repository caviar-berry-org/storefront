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
  if (!isPromoDate(date)) return null;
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
