import "server-only";
import { connection } from "next/server";
import { cache } from "react";
import { unstable_cache } from "next/cache";
import { christmasCampaign, christmasSets } from "@/content/christmas-sets";
import {
  campaignActive,
  promoSetViews,
  type PromoSetRecord,
} from "@/domain/promo-sets";
import type { Locale } from "@/i18n/routing";
import { catalogCollections } from "@/lib/catalog-collections";
import { firebaseAdminDatabase } from "../firestore";
import { catalogTag } from "./stale";
import { managedCatalogEnabled, storefrontCaviar } from "./storefront";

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

export const storefrontPromoSets = cache(async (locale: Locale) => {
  if (
    process.env.APP_ENV !== "development" ||
    process.env.PROMO_SETS_ENABLED !== "true"
  )
    return [];
  await connection();
  if (!campaignActive(christmasCampaign, new Date())) return [];
  try {
    const rows = managedCatalogEnabled()
      ? await (process.env.NODE_ENV === "development"
          ? querySets()
          : publishedSets())
      : christmasSets;
    if (!rows.length) return [];
    const products = await storefrontCaviar(locale);
    if (!campaignActive(christmasCampaign, new Date())) return [];
    return promoSetViews(rows, christmasCampaign.id, products, locale);
  } catch {
    console.error("[catalog] promo-sets unavailable");
    return [];
  }
});

export async function storefrontPromoSet(locale: Locale, id: string) {
  return (await storefrontPromoSets(locale)).find((set) => set.id === id);
}
