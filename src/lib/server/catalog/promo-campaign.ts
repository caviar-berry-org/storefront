import "server-only";

import { unstable_cache } from "next/cache";
import { cache } from "react";
import { christmasCampaign } from "@/content/christmas-sets";
import {
  validPromoCampaign,
  type PromoCampaign,
} from "@/domain/promo-campaign";
import { campaignActive } from "@/domain/promo-sets";
import { promoCampaignPath } from "@/lib/catalog-collections";
import { firebaseAdminDatabase } from "../firestore";
import { localPromoCatalog, promoEnabled } from "./promo-enabled";
import { catalogTag } from "./stale";

export async function readManagedPromoCampaign(
  db = firebaseAdminDatabase(),
  tx?: FirebaseFirestore.Transaction,
) {
  const ref = db.doc(promoCampaignPath);
  const record = (await (tx ? tx.get(ref) : ref.get())).data() as
    PromoCampaign | undefined;
  if (!record) return null;
  if (!validPromoCampaign(record)) throw new Error("Invalid promo campaign.");
  return record;
}

const cachedCampaign = unstable_cache(
  () => readManagedPromoCampaign(),
  [promoCampaignPath],
  { tags: [catalogTag("promo-sets")], revalidate: 6 * 3600 },
);

export function usesLocalPromoSets() {
  return process.env.CATALOG_SOURCE !== "firestore" || localPromoCatalog();
}

export const readPromoCampaign = cache(
  async (fresh = false): Promise<PromoCampaign | null> => {
    if (!promoEnabled()) return null;
    if (usesLocalPromoSets()) return christmasCampaign;
    return fresh || process.env.NODE_ENV === "development"
      ? readManagedPromoCampaign()
      : cachedCampaign();
  },
);

export function promoCampaignOpen(
  campaign: PromoCampaign | null,
  now = new Date(),
) {
  return (
    promoEnabled() &&
    campaign?.published === true &&
    campaignActive(campaign, now)
  );
}
