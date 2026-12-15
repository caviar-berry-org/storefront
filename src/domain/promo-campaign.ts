import type { Locale } from "../i18n/routing.ts";

export type PromoCopy = Record<Locale, string>;
export type PromoHeading = { before: string; accent: string; after: string };
export type PromoCampaign = {
  id: string;
  revision: number;
  published: boolean;
  startsOn: string;
  endsOn: string;
  winterDecor: boolean;
  title: Record<Locale, PromoHeading>;
  description: PromoCopy;
  packaging: PromoCopy;
  ready: PromoCopy;
  back: PromoCopy;
  related: PromoCopy;
};

export const promoLocales = ["ua", "en"] as const;
export const promoHeadingParts = ["before", "accent", "after"] as const;
export const promoCopyFields = [
  "description",
  "packaging",
  "ready",
  "back",
  "related",
] as const;

export function isPromoDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^2\d{3}-\d{2}-\d{2}$/.test(value))
    return false;
  const date = new Date(value + "T00:00:00Z");
  return (
    Number.isFinite(date.getTime()) && date.toISOString().startsWith(value)
  );
}

export function headingText(heading: PromoHeading) {
  return promoHeadingParts
    .map((part) => heading[part].trim())
    .filter(Boolean)
    .join(" ");
}

export function validPromoCampaign(
  record: PromoCampaign | undefined,
): record is PromoCampaign {
  return Boolean(
    record &&
    typeof record.id === "string" &&
    /^[a-z0-9][a-z0-9-]{0,99}$/.test(record.id) &&
    Number.isSafeInteger(record.revision) &&
    typeof record.published === "boolean" &&
    typeof record.winterDecor === "boolean" &&
    isPromoDate(record.startsOn) &&
    isPromoDate(record.endsOn) &&
    record.startsOn <= record.endsOn &&
    promoLocales.every(
      (locale) =>
        promoHeadingParts.every(
          (part) => typeof record.title?.[locale]?.[part] === "string",
        ) &&
        headingText(record.title[locale]) &&
        promoCopyFields.every(
          (field) => typeof record[field]?.[locale] === "string",
        ),
    ),
  );
}
