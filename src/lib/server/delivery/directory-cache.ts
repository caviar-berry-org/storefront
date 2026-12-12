import "server-only";
import { eligibleBranch, isDeliveryRef } from "@/domain/delivery";
import { firebaseAdminDatabase } from "../firestore";
import { type CarrierRow } from "./directory-client";

export type DirectoryKind = "cities" | "branches" | "streets";
export const maxObservationAge = {
  cities: 86400000,
  branches: 600000,
  streets: 600000,
};
const directory = () =>
  firebaseAdminDatabase().collection("novaPoshtaDirectoryV1");

export function entryRef(kind: DirectoryKind, ref: string, cityRef: string) {
  return directory().doc(
    kind === "streets" ? `streets-${cityRef}-${ref}` : `${kind}-${ref}`,
  );
}

export function selectable(kind: DirectoryKind, row: CarrierRow) {
  return (
    typeof row.Description === "string" &&
    !!row.Description.trim() &&
    (kind !== "branches" || (isDeliveryRef(row.CityRef) && eligibleBranch(row)))
  );
}

export async function publishRows(
  kind: DirectoryKind,
  values: CarrierRow[],
  observedAt: number,
  cityRef = "",
  missingRef?: string,
) {
  const records = new Map<string, CarrierRow>();
  for (const value of values) {
    if (!isDeliveryRef(value.Ref)) continue;
    if (kind === "streets" && value.CityRef && value.CityRef !== cityRef)
      continue;
    const row: CarrierRow = { Ref: value.Ref };
    for (const key of [
      "Description",
      "AreaDescription",
      "CategoryOfWarehouse",
      "TypeOfWarehouse",
      "WarehouseStatus",
      "DenyToSelect",
      "StreetsType",
      "CityRef",
    ]) {
      const field = value[key];
      if (
        typeof field === "string" ||
        typeof field === "number" ||
        typeof field === "boolean"
      )
        row[key] = field;
    }
    if (kind === "streets") row.CityRef = cityRef;
    if (!records.has(value.Ref) || !selectable(kind, row))
      records.set(value.Ref, row);
  }
  if (missingRef && !records.has(missingRef))
    records.set(missingRef, {
      Ref: missingRef,
      CityRef: cityRef,
      missing: true,
    });
  if (!records.size) return;
  const entries = [...records.entries()];
  const refs = entries.map(([ref]) => entryRef(kind, ref, cityRef));
  await firebaseAdminDatabase().runTransaction(async (tx) => {
    const stored = await tx.getAll(...refs);
    stored.forEach((snapshot, index) => {
      const [ref, row] = entries[index]!;
      const previous = snapshot.data();
      if (
        missingRef === ref &&
        kind === "branches" &&
        previous?.row.CityRef &&
        previous.row.CityRef !== cityRef &&
        !selectable(kind, row)
      )
        return;
      if (
        previous &&
        (previous.observedAt > observedAt ||
          (previous.observedAt === observedAt &&
            !selectable(kind, previous.row)))
      )
        return;
      tx.set(refs[index]!, { observedAt, row });
    });
  });
}

export function freshRow(
  snapshot: FirebaseFirestore.DocumentSnapshot,
  kind: DirectoryKind,
) {
  const value = snapshot.data();
  const age = Date.now() - value?.observedAt;
  return age >= 0 && age < maxObservationAge[kind]
    ? (value?.row as CarrierRow)
    : undefined;
}
