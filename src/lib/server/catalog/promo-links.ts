import "server-only";

import type { PromoSetRecord } from "@/domain/promo-sets";
import { catalogCollections } from "@/lib/catalog-collections";

export async function legacyPromoLinks(
  db: FirebaseFirestore.Firestore,
  tx: FirebaseFirestore.Transaction,
  ids: readonly string[],
) {
  if (!ids.length) return false;
  const snapshot = await tx.get(
    db
      .collection(catalogCollections["promo-sets"].records)
      .select("revision", "data.items"),
  );
  const packs = new Set(ids);
  return snapshot.docs.some((doc) => {
    const row = doc.data() as PromoSetRecord;
    return (
      !row.revision &&
      row.data?.items?.some(({ variantId }) => packs.has(variantId))
    );
  });
}
