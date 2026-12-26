import { FieldValue, type Firestore } from "firebase-admin/firestore";
import {
  christmasCampaign,
  christmasSets,
} from "../src/content/christmas-sets.ts";
import { newYearSets } from "../src/content/new-year-sets.ts";
import {
  matchesProfile,
  reviewedProfile,
} from "../src/content/promo-profiles.ts";
import { kyivDate } from "../src/domain/inquiry.ts";
import {
  productView,
  type CatalogRecord,
} from "../src/domain/managed-catalog.ts";
import { projectPromoSet, publishedFor } from "../src/domain/promo-sets.ts";
import {
  catalogCollections,
  catalogSupport,
  promoCampaignPath,
} from "../src/lib/catalog-collections.ts";
import { writeCatalogRecord } from "../src/lib/server/catalog/write-record.ts";

const kind = "promo-sets";
const paths = catalogCollections[kind];
const campaignId = christmasCampaign.id;
const retained = "good-company";
const additions = newYearSets.filter((row) => row.id !== retained);

export async function rotateNewYearSets(
  db: Firestore,
  staffId: string,
  apply = false,
) {
  if (!staffId.trim()) throw new Error("Missing staff ID");
  return db.runTransaction(async (tx) => {
    const campaign = await tx.get(db.doc(promoCampaignPath));
    if (campaign.get("id") !== campaignId)
      throw new Error("Unexpected campaign");
    const records = db.collection(paths.records);
    const views = db.collection(paths.published);
    const originals = await tx.getAll(
      ...christmasSets.map((r) => records.doc(r.id)),
    );
    const conflicts = await tx.getAll(
      ...additions.flatMap(({ id }) => [
        records.doc(id),
        views.doc(id),
        db.collection(catalogSupport.historicalReferences).doc(kind + "-" + id),
      ]),
    );
    if (conflicts.some((r) => r.exists))
      throw new Error("New Year ID already used");
    type Record = CatalogRecord<"promo-sets">;
    const changes: Record[] = [];
    const refs = new Map<string, number>();
    const track = (row: Record) => {
      for (const { variantId } of row.data.items)
        refs.set(variantId, (refs.get(variantId) ?? 0) + 1);
    };
    for (const snapshot of originals) {
      const r = snapshot.data() as Record | undefined;
      const source = christmasSets.find((o) => o.id === snapshot.id)!;
      if (
        !r ||
        !publishedFor(r, campaignId) ||
        r.data.name.ua !== source.data.name.ua ||
        r.data.items.length !== source.data.items.length ||
        !source.data.items.every((i) =>
          r.data.items.some(
            (j) => i.variantId === j.variantId && i.quantity === j.quantity,
          ),
        )
      ) {
        throw new Error("Review original set: " + snapshot.id);
      }
      const keep = snapshot.id === retained;
      if (keep && r.data.manualOutOfStock) continue;
      const record = {
        id: snapshot.id,
        rank: r.rank,
        data: keep ? { ...r.data, manualOutOfStock: true } : r.data,
        published: keep,
        everPublished: true,
        revision: (r.revision ?? 0) + 1,
      };
      changes.push(record);
      if (!r.revision) track(record);
    }
    const variants = [
      ...new Set(
        additions.flatMap((r) => r.data.items.map((i) => i.variantId)),
      ),
    ];
    const inventory = await tx.getAll(
      ...variants.map((id) => db.collection(catalogSupport.inventory).doc(id)),
    );
    const products = await tx.getAll(
      ...[
        ...new Set(
          inventory.map((p) => {
            const id = p.get("productId");
            if (!id) throw new Error("Missing inventory: " + p.id);
            return id as string;
          }),
        ),
      ].map((id) => db.collection(catalogCollections.caviar.records).doc(id)),
    );
    const catalog = products.map((doc) => {
      const product = doc.data() as CatalogRecord<"caviar"> | undefined;
      if (!product?.published)
        throw new Error("Unavailable product: " + doc.id);
      return productView(product.data, "ua", kyivDate(), true);
    });
    const preview = additions.map((row) => {
      const view = projectPromoSet(row, catalog, "ua");
      if (!view || !matchesProfile(view) || !reviewedProfile(view))
        throw new Error("Invalid offer: " + row.id);
      const record = {
        ...row,
        published: true,
        everPublished: true,
        revision: 1,
      };
      changes.push(record);
      track(record);
      return {
        id: row.id,
        priceMinor: view.priceMinor,
        available: view.stockQuantity,
      };
    });
    if (apply) {
      for (const [id, count] of refs) {
        tx.set(
          db.collection(catalogSupport.packReferences).doc(id),
          { count: FieldValue.increment(count) },
          { merge: true },
        );
      }
      for (const row of changes) {
        writeCatalogRecord(tx, db, kind, row);
        tx.create(db.collection(catalogSupport.audit).doc(), {
          kind,
          recordId: row.id,
          staffId,
          at: Date.now(),
          action:
            row.id === retained ? "save" : row.published ? "publish" : "hide",
          published: row.published,
          revision: row.revision,
        });
      }
    }
    return preview;
  });
}
