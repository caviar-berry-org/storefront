import "server-only";

import { FieldPath } from "firebase-admin/firestore";

import { christmasCampaign } from "@/content/christmas-sets";
import {
  matchesProfile,
  promoServingPhotoWidths,
} from "@/content/promo-profiles";
import { findVariant, setComponentStock } from "@/domain/catalog";
import { kyivDate } from "@/domain/inquiry";
import {
  catalogPageSize,
  productView,
  type CatalogPage,
  type CatalogCursor,
  type CatalogRecord,
} from "@/domain/managed-catalog";
import {
  projectPromoSet,
  promoCapacity,
  promoVersion,
  promoVersionLimit,
  type PromoSetRecord,
} from "@/domain/promo-sets";
import { formatMoney } from "@/lib/format-money";
import { orderCollection } from "../orders/storage";
import type { Order } from "@/domain/orders";
import {
  catalogCollections,
  catalogSupport,
  promoCampaignPath,
} from "@/lib/catalog-collections";
import { firebaseAdminDatabase } from "../firestore";
import { CatalogFieldError } from "./form-fields";
import { CatalogConflict, CatalogLinked } from "./mutation-errors";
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

export async function readPromoEditorSets(
  cursor: CatalogCursor | null = null,
  archived = false,
): Promise<CatalogPage> {
  const ordered = firebaseAdminDatabase()
    .collection(paths.records)
    .orderBy("rank")
    .orderBy(FieldPath.documentId())
    .select(
      "data.manualOutOfStock",
      "data.name",
      "data.priceMinor",
      "data.items",
      "data.gallery",
      "published",
      "everPublished",
      "archived",
      "rank",
      "revision",
    )
    .limit(catalogPageSize + 1);
  const records: CatalogRecord<"promo-sets">[] = [];
  let after = cursor;
  while (records.length <= catalogPageSize) {
    const page = await (
      after ? ordered.startAfter(after.rank, after.id) : ordered
    ).get();
    for (const doc of page.docs) {
      const row = offerRecord(doc);
      if (row && (row.everPublished && !row.published) === archived)
        records.push(row);
    }
    const last = page.docs.at(-1);
    if (!last || page.size <= catalogPageSize) break;
    after = { rank: last.get("rank") as number, id: last.id };
  }
  const available = new Map(
    !archived && records.length
      ? (await readPromoEditorInventory()).map((pack) => [
          pack.id,
          pack.available,
        ])
      : [],
  );
  const rows = records.slice(0, catalogPageSize).map(({ data, ...row }) => {
    const photo = data.gallery?.find(
      ({ key, src }) => src || Object.hasOwn(promoServingPhotoWidths, key),
    );
    const key = photo?.key as keyof typeof promoServingPhotoWidths;
    const widths = photo?.src ? undefined : promoServingPhotoWidths[key];
    const base = `/assets/img/promo-sets/${key}`;
    return {
      ...row,
      title: data.name.ua,
      subtitle: formatMoney(data.priceMinor, "ua"),
      image: photo?.src ?? (widths ? `${base}-1450.webp` : ""),
      ...(widths && {
        imageSrcSet: `${base}-206.webp ${widths[0]}w, ${base}-1450.webp ${widths[1]}w`,
      }),
      alt: photo?.alt.ua ?? "",
      manualOutOfStock: Boolean(data.manualOutOfStock),
      ...(!archived && { buildable: promoCapacity(data.items, available) }),
    };
  });
  const last = rows.at(-1);
  return {
    rows,
    next:
      last && records.length > catalogPageSize
        ? { rank: last.rank, id: last.id }
        : null,
  };
}

export async function readPromoEditorInventory() {
  const rows = await firebaseAdminDatabase()
    .collection(catalogCollections.caviar.records)
    .select("published", "data.manualOutOfStock", "data.copy.ua", "data.stock")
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
      priceMinor: pack.priceMinor,
      available: row.published ? setComponentStock(pack) : 0,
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

    if (published) validatePublication(record, products);
    await updatePackReferences(db, tx, previous, ids);
    if (next) tx.set(next.sequence, { rank: next.rank });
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

export async function changePromoEditorVisibility(
  id: string,
  revision: number,
  operation: "hide" | "restore" | "delete",
  staffId: string,
) {
  const db = firebaseAdminDatabase();
  const ref = db.collection(paths.records).doc(id);
  await db.runTransaction(async (tx) => {
    const current = offerRecord(await tx.get(ref));
    if (!current || current.revision !== revision) throw new CatalogConflict();

    if (operation === "delete") {
      const history = await tx.get(
        db.collection(catalogSupport.historicalReferences).doc(`${kind}-${id}`),
      );
      if (history.exists) throw new CatalogLinked("history");
      if (current.everPublished) {
        const orders = await tx.get(orderCollection(db).select("lines"));
        if (
          orders.docs.some((doc) =>
            (doc.get("lines") as Order["lines"] | undefined)?.some(
              (line) => line.kind === kind && line.productId === id,
            ),
          )
        )
          throw new CatalogLinked("history");
      }
      await updatePackReferences(db, tx, current, []);
      tx.delete(ref);
      tx.delete(db.collection(paths.published).doc(id));
    } else {
      const published = operation === "restore";
      if (published === current.published) throw new CatalogConflict();
      const record = {
        ...current,
        published,
        everPublished: current.everPublished || published,
        revision: revision + 1,
      };
      const ids = current.data.items.map((item) => item.variantId);
      if (published)
        validatePublication(record, await readPromoPacks(db, tx, ids));
      await updatePackReferences(db, tx, current, ids);
      writeCatalogRecord(tx, db, kind, record);
    }
    tx.create(db.collection(catalogSupport.audit).doc(), {
      kind,
      recordId: id,
      staffId,
      action: operation,
      at: Date.now(),
      revision: revision + 1,
    });
  });
}

function validatePublication(
  record: CatalogRecord<"promo-sets">,
  products: Awaited<ReturnType<typeof readPromoPacks>>,
) {
  const { data } = record;
  if (!data.items.length) throw new CatalogFieldError("itemCount");
  if (!data.gallery.length) throw new CatalogFieldError("photoCount");
  const view = projectPromoSet(record, products, "ua");
  if (!view && data.extras?.length) {
    const packs = data.items.map((item) => ({
      ...item,
      weightGrams:
        findVariant(products, item.variantId)?.variant.weightGrams ?? 0,
    }));
    if (promoVersion(data, packs).length > promoVersionLimit)
      throw new CatalogFieldError("extraCount");
  }
  if (!view || !matchesProfile(view) || (data.profileId && !view.profileId))
    throw new CatalogFieldError("profileId");
}

async function updatePackReferences(
  db: FirebaseFirestore.Firestore,
  tx: FirebaseFirestore.Transaction,
  previous: CatalogRecord<"promo-sets"> | null,
  ids: string[],
) {
  const before = previous?.revision
    ? previous.data.items.map((item) => item.variantId)
    : [];
  const changed = [...new Set([...ids, ...before])].filter(
    (key) => ids.includes(key) !== before.includes(key),
  );
  if (!changed.length) return;
  const counters = await tx.getAll(
    ...changed.map((key) => db.collection(packReferencesCollection).doc(key)),
  );
  for (const counter of counters) {
    const delta = ids.includes(counter.id) ? 1 : -1;
    tx.set(
      counter.ref,
      { count: Math.max(0, Number(counter.get("count") ?? 0) + delta) },
      { merge: true },
    );
  }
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
