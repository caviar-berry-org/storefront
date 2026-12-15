import "server-only";
import { revalidateTag } from "next/cache";
import { availabilityChanged } from "@/domain/checkout-stock";
import { campaignActive } from "@/domain/promo-sets";
import { christmasCampaign, christmasSets } from "@/content/christmas-sets";
import { promoEnabled } from "./promo-enabled";
import {
  sellableQuantity,
  type Stock,
  type PublishedCatalogKind,
} from "@/domain/managed-catalog";

export function catalogAvailabilityChanged(
  variantId: string,
  before: Stock,
  after: Stock,
) {
  if (availabilityChanged(before, after)) return true;
  if (!promoEnabled() || !campaignActive(christmasCampaign, new Date()))
    return false;
  const from = sellableQuantity(before, "") ?? 0;
  const to = sellableQuantity(after, "") ?? 0;
  return (
    from !== to &&
    christmasSets.some(({ data }) =>
      data.items.some(
        (item) =>
          item.variantId === variantId &&
          from >= item.quantity !== to >= item.quantity,
      ),
    )
  );
}

export const catalogTag = (kind: PublishedCatalogKind) =>
  `store-catalog-${kind}`;

// Route handlers cannot use updateTag. Outside a request nothing is cached to mark.
export function markCatalogStale(kind: PublishedCatalogKind) {
  try {
    revalidateTag(
      catalogTag(kind),
      promoEnabled() && campaignActive(christmasCampaign, new Date())
        ? { expire: 0 }
        : "max",
    );
  } catch {}
}
