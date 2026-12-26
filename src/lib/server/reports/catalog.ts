import "server-only";
import { unstable_cache } from "next/cache";
import { catalogCollections } from "@/lib/catalog-collections";
import { isTestProduct } from "@/domain/catalog";
import type { CaviarData } from "@/domain/managed-catalog";
import type { PromoSetRecord } from "@/domain/promo-sets";
import type { PackStock } from "@/domain/stock-speed";
import { catalogTag } from "../catalog/stale";
import { firebaseAdminDatabase } from "../firestore";
import type { Result } from "./query";

export const reportKeys = [
  process.env.APP_ENV ?? "",
  process.env.FIREBASE_PROJECT_ID ?? "",
  process.env.CATALOG_SOURCE ?? "",
];
export const readStock = unstable_cache(
  async (): Promise<Result<PackStock[]>> => {
    const snap = await firebaseAdminDatabase()
      .collection(catalogCollections.caviar.records)
      .limit(51)
      .select(
        "published",
        "data.copy.ua.name",
        "data.copy.ua.variants",
        "data.manualOutOfStock",
        "data.stock",
      )
      .get();
    if (snap.size > 50) return { error: "limit" };
    const packs: PackStock[] = [];
    for (const doc of snap.docs) {
      if (isTestProduct({ id: doc.id })) continue;
      const data = doc.get("data") as CaviarData;
      for (const v of data.copy.ua.variants) {
        const stock = data.stock[v.id] ?? {
          quantity: null,
          reserved: 0,
          batches: [],
        };
        packs.push({
          id: v.id,
          product: doc.id,
          name: data.copy.ua.name,
          weight: v.weightGrams,
          paused:
            !doc.get("published") ||
            !!data.manualOutOfStock ||
            !!v.manualOutOfStock ||
            !v.available,
          stock: {
            quantity: stock.quantity,
            reserved: stock.reserved,
            batches: [...stock.batches]
              .filter((b) => b.quantity > 0)
              .sort((a, b) => a.expiresOn.localeCompare(b.expiresOn)),
          },
        });
      }
    }
    return { data: packs, at: Date.now() };
  },
  ["staff-stock-v1", ...reportKeys],
  { revalidate: 300, tags: [catalogTag("caviar")] },
);

export async function promoRows() {
  const snapshot = await firebaseAdminDatabase()
    .collection(catalogCollections["promo-sets"].records)
    .limit(51)
    .select(
      "data.name.ua",
      "data.campaignId",
      "data.manualOutOfStock",
      "data.gift",
      "data.extras",
      "data.items",
      "rank",
      "published",
      "archived",
      "everPublished",
    )
    .get();
  if (snapshot.size > 50) return null;
  return snapshot.docs.map(
    (d) => ({ ...d.data(), id: d.id }) as PromoSetRecord,
  );
}
