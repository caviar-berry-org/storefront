import "server-only";
import { matchesProfile } from "@/content/promo-profiles";
import { packDemand, type CartLine } from "@/domain/cart";
import { findVariant, type Product } from "@/domain/catalog";
import { kyivDate } from "@/domain/inquiry";
import {
  productView,
  validCatalogId,
  type CatalogRecord,
} from "@/domain/managed-catalog";
import type { Order, OrderLine } from "@/domain/orders";
import { promoSetViews, type PromoSetRecord } from "@/domain/promo-sets";
import { getTranslator } from "@/i18n";
import type { Locale } from "@/i18n/routing";
import { catalogCollections } from "@/lib/catalog-collections";
import { promoCheckoutEnabled } from "../catalog/promo-enabled";

import {
  promoCampaignOpen,
  readManagedPromoCampaign,
} from "../catalog/promo-campaign";

export async function readOrderCatalog(
  tx: FirebaseFirestore.Transaction,
  db: FirebaseFirestore.Firestore,
  items: CartLine[],
  published: Product[],
  locale: Locale,
) {
  const ids = items
    .filter((l) => l.variantId.startsWith("promo-"))
    .map((l) => l.variantId.slice(6));
  if (
    ids.length &&
    (!promoCheckoutEnabled() || ids.some((id) => !validCatalogId(id)))
  )
    return "set_unavailable" as const;
  const campaign = ids.length ? await readManagedPromoCampaign(db, tx) : null;
  if (ids.length && !promoCampaignOpen(campaign))
    return "set_unavailable" as const;
  const rows = ids.length
    ? (
        await tx.getAll(
          ...ids.map((id) =>
            db.collection(catalogCollections["promo-sets"].published).doc(id),
          ),
        )
      ).map((doc) => ({ ...doc.data(), id: doc.id }) as PromoSetRecord)
    : [];
  const visible = (products: Product[]) =>
    campaign
      ? promoSetViews(rows, campaign.id, products, locale).filter(
          matchesProfile,
        )
      : [];
  const initial = visible(published);
  if (initial.length !== ids.length) return "set_unavailable" as const;
  const demand = packDemand(items, initial);
  const productsToRead = new Set<string>();
  for (const id of demand.keys()) {
    const match = findVariant(published, id);
    if (!match || !validCatalogId(match.product.id))
      return "product_unavailable" as const;
    productsToRead.add(match.product.id);
  }
  const snapshots = await tx.getAll(
    ...[...productsToRead]
      .sort()
      .map((id) => db.collection(catalogCollections.caviar.records).doc(id)),
  );
  const currentRecords: CatalogRecord<"caviar">[] = [];
  for (const snap of snapshots) {
    const record = snap.data() as CatalogRecord<"caviar"> | undefined;
    if (
      record?.published !== true ||
      record.id !== snap.id ||
      record.data.copy[locale].id !== record.id ||
      ("archived" in record && record.archived === true) ||
      (record.id === "checkout-test" &&
        process.env.APP_ENV === "production" &&
        process.env.TEST_PRODUCT_ENABLED !== "true")
    )
      return "product_unavailable" as const;
    currentRecords.push(record);
  }
  const products = currentRecords.map((r) =>
    productView(r.data, locale, kyivDate(), true),
  );
  const sets = visible(products);
  if (
    sets.length !== ids.length ||
    (ids.length && !promoCampaignOpen(campaign))
  )
    return "set_unavailable" as const;
  return { currentRecords, products, sets, demand, campaign, rows };
}

export function orderPositions(
  items: CartLine[],
  catalog: Exclude<Awaited<ReturnType<typeof readOrderCatalog>>, string>,
  locale: Locale,
): Pick<Order, "lines" | "inventoryLines"> {
  const { products, sets, demand, currentRecords: records } = catalog;
  const pack = (variantId: string, quantity: number) => {
    const { product, variant } = findVariant(products, variantId)!;
    return {
      variantId,
      productId: product.id,
      quantity,
      name: records.find((row) => row.id === product.id)!.data.copy.ua.name,
      weightGrams: variant.weightGrams,
    };
  };
  const lines = items.map(({ variantId, quantity }): OrderLine => {
    const set = sets.find((s) => s.variantId === variantId);
    if (set) {
      const data = catalog.rows.find((row) => row.id === set.id)!.data;
      return {
        kind: set.kind,
        productId: set.id,
        variantId,
        quantity,
        version: set.version,
        name: getTranslator(locale)("promoSet.title", { name: set.name }),
        unitPriceMinor: set.priceMinor,
        items: set.items.map((i) => pack(i.variantId, i.quantity)),
        ...(data.gift && { gift: data.gift.ua }),
        ...(data.extras?.length && {
          extras: data.extras.map((item) => item.ua),
        }),
      };
    }
    const { product, variant } = findVariant(products, variantId)!;
    return {
      variantId,
      quantity,
      productId: product.id,
      name: product.name,
      weightGrams: variant.weightGrams,
      unitPriceMinor: variant.priceMinor,
    };
  });
  return sets.length
    ? { lines, inventoryLines: Array.from(demand, ([id, n]) => pack(id, n)) }
    : { lines };
}
