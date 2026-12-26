import type { Firestore, Transaction } from "firebase-admin/firestore";
import type {
  CatalogRecord,
  PublishedCatalogKind,
} from "../../../domain/managed-catalog.ts";
import {
  catalogCollections,
  catalogRecordArchived,
} from "../../catalog-collections.ts";

export function writeCatalogRecord(
  tx: Transaction,
  db: Firestore,
  kind: PublishedCatalogKind,
  record: CatalogRecord<PublishedCatalogKind>,
) {
  const { records, published } = catalogCollections[kind];
  tx.set(db.collection(records).doc(record.id), {
    ...record,
    archived: catalogRecordArchived(record),
  });
  const view = db.collection(published).doc(record.id);
  if (record.published) {
    tx.set(view, {
      rank: record.rank,
      data: record.data,
      ...(kind === "promo-sets" && { published: true }),
    });
  } else {
    tx.delete(view);
  }
}
