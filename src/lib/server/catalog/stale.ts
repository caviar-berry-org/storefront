import "server-only";
import { revalidateTag } from "next/cache";
import { availabilityChanged } from "@/domain/checkout-stock";
import {
  sellableQuantity,
  type Stock,
  type PublishedCatalogKind,
} from "@/domain/managed-catalog";
import { promoEnabled } from "./promo-enabled";

export type CatalogStockChange = {
  variantId: string;
  before: Stock;
  after: Stock;
};

export function promoThresholdCrossed(
  before: Stock,
  after: Stock,
  requirements: readonly number[],
) {
  const from = sellableQuantity(before, "") ?? 0;
  const to = sellableQuantity(after, "") ?? 0;
  return (
    from !== to &&
    requirements.some(
      (quantity) => Math.floor(from / quantity) !== Math.floor(to / quantity),
    )
  );
}

export async function refreshStockCatalog(
  changes: readonly CatalogStockChange[],
) {
  const changed = changes.filter(
    ({ before, after }) =>
      sellableQuantity(before, "") !== sellableQuantity(after, ""),
  );
  if (!changed.length) return;
  const caviarChanged = changed.some(({ before, after }) =>
    availabilityChanged(before, after),
  );
  const thresholds = promoEnabled()
    ? await import("./promo-sets")
        .then(({ promoStockThresholds }) => promoStockThresholds())
        .catch(() => undefined)
    : null;
  if (
    caviarChanged ||
    thresholds === undefined ||
    (thresholds &&
      changed.some(({ variantId, before, after }) =>
        promoThresholdCrossed(before, after, thresholds.get(variantId) ?? []),
      ))
  )
    markCatalogStale("caviar", thresholds !== null);
}

export const catalogTag = (kind: PublishedCatalogKind) =>
  `store-catalog-${kind}`;

// Route handlers cannot use updateTag.
export function markCatalogStale(
  kind: PublishedCatalogKind,
  immediate = kind === "promo-sets",
) {
  try {
    revalidateTag(catalogTag(kind), immediate ? { expire: 0 } : "max");
  } catch {}
}
