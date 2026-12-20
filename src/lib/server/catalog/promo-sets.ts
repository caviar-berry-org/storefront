import "server-only";
import { cartSet } from "@/domain/cart";
import { connection } from "next/server";
import { cache } from "react";
import { unstable_cache } from "next/cache";
import { christmasSets } from "@/content/christmas-sets";
import {
  campaignDeadline,
  matchesPromoVersion,
  positivePromoInteger,
  promoSetViews,
  publishedFor,
  type PromoSetRecord,
} from "@/domain/promo-sets";
import type { Locale } from "@/i18n/routing";
import { catalogCollections } from "@/lib/catalog-collections";
import { firebaseAdminDatabase } from "../firestore";
import { promoCheckoutEnabled, promoEnabled } from "./promo-enabled";
import { catalogTag } from "./stale";
import type { Product } from "@/domain/catalog";
import { matchesProfile } from "@/content/promo-profiles";
import { storefrontCaviar, freshCaviar } from "./storefront";

import {
  promoCampaignOpen,
  readPromoCampaign,
  usesLocalPromoSets,
  readManagedPromoCampaign,
} from "./promo-campaign";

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

function catalogSets(fresh: boolean) {
  if (usesLocalPromoSets()) return christmasSets;
  return fresh || process.env.NODE_ENV === "development"
    ? querySets()
    : publishedSets();
}

export async function promoStockThresholds() {
  const campaign = await readPromoCampaign();
  if (!campaign || !promoCampaignOpen(campaign)) return null;
  const thresholds = new Map<string, number[]>();
  for (const row of await catalogSets(false)) {
    if (!publishedFor(row, campaign.id) || !Array.isArray(row.data.items))
      continue;
    for (const item of row.data.items) {
      if (!positivePromoInteger(item?.quantity)) continue;
      const quantities = thresholds.get(item.variantId);
      if (quantities) {
        if (!quantities.includes(item.quantity)) quantities.push(item.quantity);
      } else thresholds.set(item.variantId, [item.quantity]);
    }
  }
  return thresholds.size ? thresholds : null;
}

async function readSets(
  locale: Locale,
  fresh: boolean,
  inventory?: readonly Product[],
) {
  const campaign = await readPromoCampaign(fresh);
  if (!campaign || !promoCampaignOpen(campaign)) return null;
  const rows = await catalogSets(fresh);
  if (!rows.some((row) => publishedFor(row, campaign.id))) return null;
  const products =
    inventory ??
    (await (fresh ? freshCaviar(locale) : storefrontCaviar(locale)));
  if (!promoCampaignOpen(campaign)) return null;
  const sets = promoSetViews(rows, campaign.id, products, locale).filter(
    matchesProfile,
  );
  return sets.length ? { campaign, sets } : null;
}

const cachedSets = cache(async (locale: Locale) => {
  try {
    return await readSets(locale, false);
  } catch {
    console.error("[catalog] promo-sets unavailable");
    return null;
  }
});

export async function storefrontPromoCampaign(locale: Locale) {
  if (!promoEnabled()) return null;
  await connection();
  return cachedSets(locale);
}

export async function merchantPromoCampaign() {
  if (!promoCheckoutEnabled()) return null;
  return readSets("ua", false);
}
export async function cartCampaign(locale: Locale, strict = false) {
  if (!promoEnabled()) return;
  const result = await (strict ? readSets(locale, false) : cachedSets(locale));
  if (!result) return;
  const { campaign, sets } = result;
  return {
    deadline: campaignDeadline(campaign.endsOn),
    checkout: promoCheckoutEnabled(),
    managed: !usesLocalPromoSets(),
    observedAt: Date.now(),
    sets: sets.map(cartSet),
  };
}
export async function cartPromoSets(inventory: readonly Product[]) {
  return (await readSets("ua", false, inventory))?.sets ?? [];
}
export async function freshPromoSets(
  inventory?: readonly Product[],
  locale: Locale = "ua",
) {
  return (await readSets(locale, true, inventory))?.sets ?? [];
}

export async function transactionalPromoOffer(
  tx: FirebaseFirestore.Transaction,
  db: FirebaseFirestore.Firestore,
  id: string,
  version: string,
) {
  if (!promoEnabled() || usesLocalPromoSets()) return null;
  const campaign = await readManagedPromoCampaign(db, tx);
  if (!campaign || !promoCampaignOpen(campaign)) return null;
  const row = (
    await tx.get(db.collection(catalogCollections[kind].published).doc(id))
  ).data() as PromoSetRecord | undefined;
  if (
    !row ||
    !publishedFor(row, campaign.id) ||
    !matchesPromoVersion(row, version) ||
    !promoCampaignOpen(campaign)
  )
    return null;
  return campaign;
}

export async function storefrontPromoSet(locale: Locale, id: string) {
  return (await storefrontPromoCampaign(locale))?.sets.find(
    (set) => set.id === id,
  );
}

export async function promoDetail(locale: Locale, id: string) {
  const result = await storefrontPromoCampaign(locale);
  if (!result) return null;
  const { campaign, sets: all } = result;
  const set = all.find((row) => row.id === id);
  if (!set) return null;
  const deadline = campaignDeadline(campaign.endsOn);
  const initial = Math.ceil((deadline - Date.now()) / 1000);
  if (initial <= 0) return null;
  return {
    campaign,
    set,
    others: all.filter((row) => row.id !== id),
    deadline,
    initial,
  };
}
