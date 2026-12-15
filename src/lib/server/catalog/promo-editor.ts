import "server-only";

import { FieldPath } from "firebase-admin/firestore";

import { christmasCampaign } from "@/content/christmas-sets";
import { matchesProfile } from "@/content/promo-profiles";
import { kyivDate } from "@/domain/inquiry";
import {
  productView,
  type CatalogCursor,
  type CatalogRecord,
} from "@/domain/managed-catalog";
import { projectPromoSet, type PromoSetRecord } from "@/domain/promo-sets";
import {
  catalogCollections,
  catalogSupport,
  promoCampaignPath,
} from "@/lib/catalog-collections";
import { firebaseAdminDatabase } from "../firestore";
import { CatalogFieldError } from "./form-fields";
import { CatalogConflict } from "./mutation-errors";
import { readManagedPromoCampaign } from "./promo-campaign";
import { promoCampaignInput, promoOfferInput } from "./promo-form";
import {
  inventoryCollection,
  nextCatalogRank,
  packReferencesCollection,
  writeCatalogRecord,
} from "./projection";

const kind = "promo-sets";
const paths = catalogCollections[kind];

export async function readPromoEditorCampaign() {
  return (
    (await readManagedPromoCampaign()) ?? {
      ...christmasCampaign,
      published: false,
    }
  );
}

export async function savePromoCampaign(
  form: FormData,
  revision: number,
  staffId: string,
) {
  const db = firebaseAdminDatabase();
  const ref = db.doc(promoCampaignPath);
  await db.runTransaction(async (tx) => {
    const saved = await tx.get(ref);
    if ((saved.get("revision") ?? 0) !== revision) throw new CatalogConflict();
    const campaign = promoCampaignInput(
      form,
      saved.get("id") ?? christmasCampaign.id,
      revision + 1,
    );
    tx.set(ref, campaign);
    tx.create(db.collection(catalogSupport.audit).doc(), {
      kind,
      recordId: campaign.id,
      staffId,
      action: "campaign",
      at: Date.now(),
      published: campaign.published,
      revision: campaign.revision,
    });
  });
}

function offerRecord(
  snapshot: FirebaseFirestore.DocumentSnapshot,
): CatalogRecord<"promo-sets"> | null {
  const row = snapshot.data() as PromoSetRecord | undefined;
  if (!row) return null;
  return {
    id: snapshot.id,
    data: row.data,
    rank: row.rank,
    published: row.published === true && !row.archived,
    everPublished: Boolean(row.everPublished || row.published || row.archived),
    revision: row.revision ?? 0,
  };
}

export async function readPromoEditorSet(id: string) {
  return offerRecord(
    await firebaseAdminDatabase().collection(paths.records).doc(id).get(),
  );
}

export async function readPromoEditorSets(cursor?: CatalogCursor) {
  const size = 12;
  const ordered = firebaseAdminDatabase()
    .collection(paths.records)
    .orderBy("rank")
    .orderBy(FieldPath.documentId());
  const rows = await (
    cursor ? ordered.startAfter(cursor.rank, cursor.id) : ordered
  )
    .select(
      "data.name",
      "data.priceMinor",
      "data.items",
      "published",
      "everPublished",
      "archived",
      "rank",
      "revision",
    )
    .limit(size + 1)
    .get();
  const records = rows.docs.slice(0, size).flatMap((doc) => {
    const row = offerRecord(doc);
    return row ? [row] : [];
  });
  const last = records.at(-1);
  return {
    records,
    next: last && rows.size > size ? { rank: last.rank, id: last.id } : null,
  };
}

export async function readPromoEditorInventory() {
  const rows = await firebaseAdminDatabase()
    .collection(catalogCollections.caviar.records)
    .select("published", "data.copy.ua", "data.stock")
    .get();
  return rows.docs.flatMap((doc) => {
    const row = doc.data() as CatalogRecord<"caviar">;
    if (doc.id === "checkout-test") return [];
    const view = productView(row.data, "ua", kyivDate(), true);
    return view.variants.map((pack) => ({
      id: pack.id,
      productId: doc.id,
      name: view.name,
      weight: pack.weightGrams,
      available:
        row.published && pack.available ? (pack.stockQuantity ?? 0) : 0,
    }));
  });
}

export async function savePromoEditorSet(
  id: string,
  editing: boolean,
  revision: number,
  form: FormData,
  staffId: string,
) {
  const db = firebaseAdminDatabase();
  const ref = db.collection(paths.records).doc(id);
  const published = form.get("published") === "on";
  await db.runTransaction(async (tx) => {
    const snapshot = await tx.get(ref);
    const previous = offerRecord(snapshot);
    if (Boolean(previous) !== editing || (previous?.revision ?? 0) !== revision)
      throw new CatalogConflict();

    const campaign = await readManagedPromoCampaign(db, tx);
    const data = promoOfferInput(
      form,
      previous?.data.campaignId ?? campaign?.id ?? christmasCampaign.id,
    );
    const ids = data.items.map((item) => item.variantId);
    const products = await readPromoPacks(db, tx, ids);
    const next = previous ? null : await nextCatalogRank(tx, db, kind);
    const record = {
      id,
      data,
      rank: previous?.rank ?? next!.rank,
      published,
      everPublished: Boolean(previous?.everPublished || published),
      revision: revision + 1,
    };

    if (published) {
      if (!ids.length) throw new CatalogFieldError("itemCount");
      if (!data.gallery.length) throw new CatalogFieldError("photoCount");
      const view = projectPromoSet(record, products, "ua");
      if (!view || !matchesProfile(view))
        throw new CatalogFieldError("profileId");
      if (data.profileId && !view.profileId)
        throw new CatalogFieldError("profileId");
    }
    const before = previous?.revision
      ? previous.data.items.map((item) => item.variantId)
      : [];
    const changed = [...new Set([...ids, ...before])].filter(
      (key) => ids.includes(key) !== before.includes(key),
    );
    const refs = changed.map((key) =>
      db.collection(packReferencesCollection).doc(key),
    );
    const counters = refs.length ? await tx.getAll(...refs) : [];
    if (next) tx.set(next.sequence, { rank: next.rank });
    counters.forEach((counter, index) => {
      const delta = ids.includes(changed[index]!) ? 1 : -1;
      tx.set(
        counter.ref,
        { count: Math.max(0, Number(counter.get("count") ?? 0) + delta) },
        { merge: true },
      );
    });
    writeCatalogRecord(tx, db, kind, record);
    tx.create(db.collection(catalogSupport.audit).doc(), {
      kind,
      recordId: id,
      staffId,
      action:
        previous?.published === published
          ? "save"
          : published
            ? "publish"
            : "hide",
      published,
      at: Date.now(),
      revision: record.revision,
    });
  });
}

async function readPromoPacks(
  db: FirebaseFirestore.Firestore,
  tx: FirebaseFirestore.Transaction,
  ids: string[],
) {
  const packs = ids.length
    ? await tx.getAll(
        ...ids.map((id) => db.collection(inventoryCollection).doc(id)),
      )
    : [];
  const productsById = new Set<string>();
  packs.forEach((pack, index) => {
    const productId = pack.get("productId");
    if (
      !pack.exists ||
      typeof productId !== "string" ||
      productId === "checkout-test"
    )
      throw new CatalogFieldError(`items.${index}.variantId`);
    productsById.add(productId);
  });
  const records = productsById.size
    ? await tx.getAll(
        ...[...productsById].map((id) =>
          db.collection(catalogCollections.caviar.records).doc(id),
        ),
      )
    : [];
  const products = records.flatMap((doc) => {
    const product = doc.data() as CatalogRecord<"caviar"> | undefined;
    return product ? [productView(product.data, "ua", kyivDate(), true)] : [];
  });
  packs.forEach((pack, index) => {
    if (
      !products.some(
        (product) =>
          product.id === pack.get("productId") &&
          product.variants.some((variant) => variant.id === pack.id),
      )
    )
      throw new CatalogFieldError(`items.${index}.variantId`);
  });
  return products;
}
