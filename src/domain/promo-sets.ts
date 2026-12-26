import {
  findVariant,
  isTestProduct,
  setComponentStock,
  type Product,
} from "./catalog.ts";
import { kyivDate } from "./inquiry.ts";
import { validCatalogId } from "./managed-catalog.ts";
import type { Locale } from "../i18n/routing.ts";

type Copy = Record<Locale, string>;
export const promoItemLimit = 24;
export const promoExtraLimit = 8;
export const promoVersionLimit = 2048;
export const promoGalleryLimit = 8;

export type PromoInventoryPack = {
  id: string;
  productId: string;
  name: string;
  weight: number;
  priceMinor: number;
  available: number;
};

export function promoCapacity(
  items: PromoSetData["items"],
  available: ReadonlyMap<string, number>,
) {
  if (!items.length) return 0;
  return items.reduce((capacity, item) => {
    if (!positivePromoInteger(item.quantity)) return 0;
    return Math.min(
      capacity,
      Math.floor((available.get(item.variantId) ?? 0) / item.quantity),
    );
  }, Number.MAX_SAFE_INTEGER);
}

export interface PromoSetData {
  expectedRestockOn?: string;
  manualOutOfStock?: boolean;
  campaignId: string;
  profileId?: string;
  name: Copy;
  priceMinor: number;
  regularPriceMinor: number;
  items: { variantId: string; quantity: number }[];
  gift?: Copy;
  slogan?: Copy;
  extras?: Copy[];
  featuredExtra?: number;
  gallery: { key: string; src?: string; alt: Copy }[];
}

export function promoExtras(data: PromoSetData) {
  return data.extras ?? (data.gift ? [data.gift] : []);
}

function extraWords(text: string) {
  return text
    .toLowerCase()
    .replace(/[^\p{L}]+/gu, " ")
    .trim();
}

function isPackaging({ ua, en }: Copy) {
  return (
    /(?:^| )(?:упаковка|упакування|пакування|паковання|подарункова коробка)(?:$| (?:з|із|для|у|в) )/.test(
      extraWords(ua),
    ) ||
    /(?:^| )(?:packaging|gift wrap|gift wrapping|gift box)(?:$| (?:with|for) )/.test(
      extraWords(en),
    )
  );
}

export function featuredExtraIndex(data: PromoSetData) {
  return data.gift ? 0 : data.featuredExtra;
}

function extraVersion(data: PromoSetData) {
  const extras = promoExtras(data);
  return extras.length < 2
    ? [extras[0]?.ua, extras[0]?.en]
    : extras.map(({ ua, en }) => [ua, en]);
}

export function promoVersion(
  data: PromoSetData,
  items: { variantId: string; quantity: number; weightGrams: number }[],
) {
  return JSON.stringify([
    data.campaignId,
    items.map((i) => [i.variantId, i.quantity, i.weightGrams]),
    ...extraVersion(data),
  ]);
}

export interface PromoSetRecord {
  id: string;
  rank: number;
  published: boolean;
  archived?: boolean;
  everPublished?: boolean;
  revision?: number;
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

export function positivePromoInteger(value: number) {
  return Number.isSafeInteger(value) && value > 0;
}

export function projectPromoSet(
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
    !positivePromoInteger(data.priceMinor) ||
    !positivePromoInteger(data.regularPriceMinor) ||
    data.regularPriceMinor <= data.priceMinor ||
    !Array.isArray(data.items) ||
    !data.items.length ||
    (data.gift !== undefined &&
      (!bilingual(data.gift) || data.extras !== undefined)) ||
    (data.slogan !== undefined && !bilingual(data.slogan)) ||
    (data.extras !== undefined &&
      (!Array.isArray(data.extras) ||
        data.extras.length > promoExtraLimit ||
        !data.extras.every(bilingual))) ||
    (data.featuredExtra !== undefined &&
      (!Number.isInteger(data.featuredExtra) ||
        !data.extras?.[data.featuredExtra])) ||
    !Array.isArray(data.gallery) ||
    !data.gallery.length ||
    !data.gallery.every(
      (photo) => validCatalogId(photo?.key) && bilingual(photo.alt),
    )
  )
    return null;
  const seen = new Set<string>();
  const items = [];
  let jars = 0;
  let weightGrams = 0;
  const available = new Map<string, number>();
  for (const item of data.items) {
    if (
      !validCatalogId(item?.variantId) ||
      !positivePromoInteger(item.quantity) ||
      seen.has(item.variantId)
    )
      return null;
    const { variantId, quantity } = item;
    seen.add(variantId);
    const match = findVariant(products, variantId);
    if (!match || isTestProduct(match.product)) return null;
    const { product, variant } = match;
    if (!positivePromoInteger(variant.weightGrams)) return null;
    jars += quantity;
    weightGrams += quantity * variant.weightGrams;
    if (!positivePromoInteger(weightGrams)) return null;
    const remaining = setComponentStock(variant);
    available.set(variantId, remaining);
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
  const version = promoVersion(data, items);
  if (version.length > promoVersionLimit) return null;
  const extras = promoExtras(data);
  return {
    kind: "promo-sets" as const,
    id,
    profileId:
      data.gallery[0]?.key === "profile" ? (data.profileId ?? id) : undefined,
    variantId: "promo-" + id,
    ...(data.manualOutOfStock &&
      data.expectedRestockOn && { expectedRestockOn: data.expectedRestockOn }),
    version,
    name: data.name[locale],
    items,
    jars,
    weightGrams,
    ...(data.manualOutOfStock && { manualOutOfStock: true }),
    stockQuantity: data.manualOutOfStock
      ? 0
      : promoCapacity(data.items, available),
    priceMinor: data.priceMinor,
    regularPriceMinor: data.regularPriceMinor,
    savingMinor: data.regularPriceMinor - data.priceMinor,
    slogan: data.slogan?.[locale],
    extras: extras.map((item) => item[locale]),
    hasPackaging: extras.some(isPackaging),
    featuredExtra: featuredExtraIndex(data),
    gift: data.gift?.[locale],
    gallery: data.gallery.map(
      ({ key, src, alt }): { key: string; src?: string; alt: string } => ({
        key,
        ...(src && { src }),
        alt: alt[locale],
      }),
    ),
  };
}

export type PromoSetView = NonNullable<ReturnType<typeof projectPromoSet>>;

export function publishedFor(row: PromoSetRecord, campaignId: string) {
  return (
    row?.published === true &&
    !row.archived &&
    row.data?.campaignId === campaignId &&
    Number.isSafeInteger(row.rank)
  );
}

export function matchesPromoVersion(record: PromoSetRecord, version: string) {
  try {
    const [campaignId, items, ...extras] = JSON.parse(version) as [
      unknown,
      [string, number, number][],
      ...unknown[],
    ];
    return (
      campaignId === record.data.campaignId &&
      JSON.stringify(extras) === JSON.stringify(extraVersion(record.data)) &&
      items.length === record.data.items.length &&
      record.data.items.every(
        ({ variantId, quantity }, index) =>
          variantId === items[index]?.[0] && quantity === items[index]?.[1],
      )
    );
  } catch {
    return false;
  }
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
    const view = projectPromoSet(row, products, locale);
    if (view) views.push(view);
  }
  return views.sort((a, b) => a.jars - b.jars);
}
