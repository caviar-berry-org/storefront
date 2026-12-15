import { findVariant, isTestProduct, type Product } from "./catalog.ts";
import { kyivDate } from "./inquiry.ts";
import { validCatalogId } from "./managed-catalog.ts";
import type { Locale } from "../i18n/routing.ts";

type Copy = Record<Locale, string>;
export interface PromoSetData {
  campaignId: string;
  profileId?: string;
  name: Copy;
  priceMinor: number;
  regularPriceMinor: number;
  items: { variantId: string; quantity: number }[];
  gift?: Copy;
  gallery: { key: string; alt: Copy }[];
}

export interface PromoSetRecord {
  id: string;
  rank: number;
  published: boolean;
  archived?: boolean;
  data: PromoSetData;
}

export function campaignActive(
  period: { startsOn: string; endsOn: string; published?: boolean },
  now: Date,
) {
  if (period.published === false) return false;
  const today = kyivDate(now);
  return today >= period.startsOn && today <= period.endsOn;
}

export function campaignDeadline(endsOn: string) {
  const midnight = Date.parse(endsOn + "T00:00:00Z") + 86400000;
  const offset = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Kyiv",
    hour: "2-digit",
    hourCycle: "h23",
  }).format(midnight);
  return midnight - Number(offset) * 3600000;
}

function bilingual(copy: Copy | undefined) {
  return (
    typeof copy?.ua === "string" &&
    copy.ua.trim() !== "" &&
    typeof copy.en === "string" &&
    copy.en.trim() !== ""
  );
}

function positive(value: number) {
  return Number.isSafeInteger(value) && value > 0;
}

function projectSet(
  { id, data }: PromoSetRecord,
  products: readonly Product[],
  locale: Locale,
) {
  if (
    !validCatalogId(id) ||
    !validCatalogId("promo-" + id) ||
    findVariant(products, "promo-" + id) ||
    (data.profileId !== undefined && !validCatalogId(data.profileId)) ||
    !bilingual(data.name) ||
    !positive(data.priceMinor) ||
    !positive(data.regularPriceMinor) ||
    data.regularPriceMinor <= data.priceMinor ||
    !Array.isArray(data.items) ||
    !data.items.length ||
    (data.gift !== undefined && !bilingual(data.gift)) ||
    !Array.isArray(data.gallery) ||
    !data.gallery.length ||
    !data.gallery.every(
      (photo) => validCatalogId(photo?.key) && bilingual(photo.alt),
    )
  )
    return null;
  const seen = new Set<string>();
  const items = [];
  let jars = 0,
    weightGrams = 0,
    stockQuantity = Number.MAX_SAFE_INTEGER;
  for (const item of data.items) {
    if (
      !validCatalogId(item?.variantId) ||
      !positive(item.quantity) ||
      seen.has(item.variantId)
    )
      return null;
    const { variantId, quantity } = item;
    seen.add(variantId);
    const match = findVariant(products, variantId);
    if (!match || isTestProduct(match.product)) return null;
    const { product, variant } = match;
    if (!positive(variant.weightGrams)) return null;
    jars += quantity;
    weightGrams += quantity * variant.weightGrams;
    if (!positive(weightGrams)) return null;
    const remaining =
      variant.available && positive(variant.stockQuantity ?? 0)
        ? variant.stockQuantity!
        : 0;
    stockQuantity = Math.min(stockQuantity, Math.floor(remaining / quantity));
    items.push({
      variantId,
      quantity,
      missing: Math.max(0, quantity - remaining),
      weightGrams: variant.weightGrams,
      productId: product.id,
      slug: product.slug,
      name: product.name,
    });
  }
  const version = JSON.stringify([
    data.campaignId,
    items.map((i) => [i.variantId, i.quantity, i.weightGrams]),
    data.gift?.ua,
    data.gift?.en,
  ]);
  return {
    kind: "promo-sets" as const,
    id,
    profileId: data.profileId ?? id,
    variantId: "promo-" + id,
    version,
    name: data.name[locale],
    items,
    jars,
    weightGrams,
    stockQuantity,
    priceMinor: data.priceMinor,
    regularPriceMinor: data.regularPriceMinor,
    savingMinor: data.regularPriceMinor - data.priceMinor,
    gift: data.gift?.[locale],
    gallery: data.gallery.map(({ key, alt }) => ({ key, alt: alt[locale] })),
  };
}

export type PromoSetView = NonNullable<ReturnType<typeof projectSet>>;

export function publishedFor(row: PromoSetRecord, campaignId: string) {
  return (
    row?.published === true &&
    !row.archived &&
    row.data?.campaignId === campaignId &&
    Number.isSafeInteger(row.rank)
  );
}

export function promoSetViews(
  rows: readonly PromoSetRecord[],
  campaignId: string,
  products: readonly Product[],
  locale: Locale,
): PromoSetView[] {
  const views: PromoSetView[] = [];
  for (const row of rows
    .filter((row) => publishedFor(row, campaignId))
    .sort(
      (a, b) => a.rank - b.rank || String(a.id).localeCompare(String(b.id)),
    )) {
    const view = projectSet(row, products, locale);
    if (view) views.push(view);
  }
  return views.sort((a, b) => a.jars - b.jars);
}
