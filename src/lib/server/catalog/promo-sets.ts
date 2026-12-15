import "server-only";
import { cartSet } from "@/domain/cart";
import { connection } from "next/server";
import { cache } from "react";
import { unstable_cache } from "next/cache";
import { christmasCampaign, christmasSets } from "@/content/christmas-sets";
import {
  campaignActive,
  campaignDeadline,
  promoSetViews,
  publishedFor,
  type PromoSetRecord,
} from "@/domain/promo-sets";
import type { Locale } from "@/i18n/routing";
import { catalogCollections } from "@/lib/catalog-collections";
import { firebaseAdminDatabase } from "../firestore";
import { promoEnabled } from "./promo-enabled";
import { catalogTag } from "./stale";
import type { Product } from "@/domain/catalog";
import { matchesProfile } from "@/content/promo-profiles";
import {
  managedCatalogEnabled,
  storefrontCaviar,
  freshCaviar,
} from "./storefront";

const kind = "promo-sets";
const tag = catalogTag(kind);
async function querySets() {
  const snapshot = await firebaseAdminDatabase()
    .collection(catalogCollections[kind].published)
    .orderBy("rank")
    .get();
  return snapshot.docs.map(
    (doc) => ({ ...doc.data(), id: doc.id }) as PromoSetRecord,
  );
}
const publishedSets = unstable_cache(
  querySets,
  [tag, catalogCollections[kind].published],
  { tags: [tag], revalidate: 6 * 3600 },
);

async function readSets(
  locale: Locale,
  fresh: boolean,
  inventory?: readonly Product[],
) {
  if (!promoEnabled() || !campaignActive(christmasCampaign, new Date()))
    return [];
  const local =
    process.env.NODE_ENV === "development" &&
    !process.env.VERCEL &&
    process.env.PROMO_SETS_LOCAL_CATALOG === "true";
  const rows =
    !managedCatalogEnabled() || local
      ? christmasSets
      : await (fresh || process.env.NODE_ENV === "development"
          ? querySets()
          : publishedSets());
  if (!rows.some((row) => publishedFor(row, christmasCampaign.id))) return [];
  const products =
    inventory ??
    (await (fresh ? freshCaviar(locale) : storefrontCaviar(locale)));
  if (!campaignActive(christmasCampaign, new Date())) return [];
  return promoSetViews(rows, christmasCampaign.id, products, locale).filter(
    matchesProfile,
  );
}

const cachedSets = cache(async (locale: Locale) => {
  try {
    return await readSets(locale, false);
  } catch {
    console.error("[catalog] promo-sets unavailable");
    return [];
  }
});

export async function storefrontPromoSets(locale: Locale) {
  if (!promoEnabled()) return [];
  await connection();
  return cachedSets(locale);
}
export async function cartCampaign(locale: Locale) {
  if (!promoEnabled()) return;
  const sets = await cachedSets(locale);
  if (!sets.length) return;
  return {
    deadline: campaignDeadline(christmasCampaign.endsOn),
    sets: sets.map(cartSet),
  };
}
export function cartPromoSets(inventory: readonly Product[]) {
  return readSets("ua", false, inventory);
}
export function freshPromoSets(
  inventory?: readonly Product[],
  locale: Locale = "ua",
) {
  return readSets(locale, true, inventory);
}

export async function storefrontPromoSet(locale: Locale, id: string) {
  return (await storefrontPromoSets(locale)).find((set) => set.id === id);
}

export async function promoDetail(locale: Locale, id: string) {
  const all = await storefrontPromoSets(locale);
  const set = all.find((row) => row.id === id);
  if (!set) return null;
  const deadline = campaignDeadline(christmasCampaign.endsOn);
  const initial = Math.ceil((deadline - Date.now()) / 1000);
  if (initial <= 0) return null;
  return { set, others: all.filter((row) => row.id !== id), deadline, initial };
}
