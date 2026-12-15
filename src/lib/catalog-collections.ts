import type { PublishedCatalogKind } from "../domain/managed-catalog.ts";

export const catalogRoot = "catalog/main";

export const catalogCollections = {
  "gift-sets": {
    records: `${catalogRoot}/giftSets`,
    published: `${catalogRoot}/publishedGiftSets`,
  },
  "promo-sets": {
    records: catalogRoot + "/promoSets",
    published: catalogRoot + "/publishedPromoSets",
  },
  caviar: {
    records: `${catalogRoot}/caviar`,
    published: `${catalogRoot}/publishedCaviar`,
  },
} satisfies Record<
  PublishedCatalogKind,
  { records: string; published: string }
>;

export const catalogSupport = {
  inventory: `${catalogRoot}/inventory`,
  packReferences: `${catalogRoot}/packReferences`,
  historicalReferences: `${catalogRoot}/historicalReferences`,
  settings: `${catalogRoot}/settings`,
  slugs: `${catalogRoot}/slugs`,
  audit: `${catalogRoot}/audit`,
};

export function catalogRecordArchived(record: {
  published: boolean;
  everPublished: boolean;
}) {
  return !record.published && record.everPublished;
}

export const promoCampaignPath = `${catalogSupport.settings}/promo-campaign`;
