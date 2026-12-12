import "server-only";
import { unstable_cache } from "next/cache";
import { isDeliveryRef, type DeliveryOption } from "@/domain/delivery";
import { firebaseAdminDatabase } from "../firestore";
import {
  entryRef,
  freshRow,
  publishRows,
  selectable,
  type DirectoryKind,
} from "./directory-cache";
import {
  DirectoryFailure,
  readDirectory,
  type CarrierRow,
  type DeliveryBudget,
} from "./directory-client";

const methods = {
  cities: "getCities",
  branches: "getWarehouses",
  streets: "getStreet",
} as const;

async function search(kind: DirectoryKind, query: string, cityRef = "") {
  const observedAt = Date.now();
  const limit = kind === "cities" ? "20" : kind === "branches" ? "100" : "50";
  const rows = await readDirectory(methods[kind], {
    FindByString: query,
    Limit: limit,
    ...(cityRef && { CityRef: cityRef }),
    ...(kind !== "streets" && { Page: "1" }),
    ...(kind === "branches" && { TypeOfWarehouse: "" }),
  });
  await publishRows(kind, rows, observedAt, cityRef);
  return rows;
}

const cities = unstable_cache(
  (query: string) => search("cities", query),
  ["nova-cities-v2"],
  { revalidate: 86400 },
);
const branches = unstable_cache(
  (city: string, query: string) => search("branches", query, city),
  ["nova-branches-v2"],
  { revalidate: 600 },
);

function cityRegion(city: CarrierRow) {
  if (city.Description === "Київ" || city.Description === "Севастополь")
    return city.Description;
  return typeof city.AreaDescription === "string" ? city.AreaDescription : null;
}

export const readDeliveryRegion = unstable_cache(
  async (ref: string) => {
    const cities = await readDirectory(
      "getCities",
      { Ref: ref, Limit: "1" },
      "region",
    );
    const city = cities.find((row) => row.Ref === ref);
    return city ? cityRegion(city) : null;
  },
  ["nova-delivery-region-v1"],
  { revalidate: 2592000 },
);

export async function deliveryOptions(
  kind: string,
  query: string,
  cityRef?: string,
): Promise<DeliveryOption[]> {
  if (kind === "cities")
    return (await cities(query))
      .filter((r) => isDeliveryRef(r.Ref) && selectable("cities", r))
      .map((r) => ({
        ref: String(r.Ref),
        label: `${r.Description}${r.AreaDescription ? `, ${r.AreaDescription}` : ""}`,
      }));
  if (!isDeliveryRef(cityRef) || (kind !== "streets" && kind !== "branches"))
    throw new Error("Invalid delivery query.");
  const rows =
    kind === "branches"
      ? await branches(cityRef, query)
      : await search(kind, query, cityRef);
  return rows
    .filter(
      (r) =>
        isDeliveryRef(r.Ref) &&
        selectable(kind, r) &&
        ((kind === "streets" && !r.CityRef) || r.CityRef === cityRef),
    )
    .map((r) => ({
      ref: String(r.Ref),
      label: String(r.Description),
      cityRef,
    }));
}

type DeliveryInput = {
  cityRef?: string;
  branchRef?: string;
  streetRef?: string;
  street?: string;
  house?: string;
  apartment?: string;
  entrance?: string;
  floor?: string;
  delivery: string;
  address: string;
};

function destination(
  input: DeliveryInput,
  kind: "streets" | "branches",
  city: CarrierRow,
  place: CarrierRow,
) {
  if (
    city.Ref !== input.cityRef ||
    !selectable("cities", city) ||
    place.CityRef !== input.cityRef ||
    place.Ref !== (kind === "streets" ? input.streetRef : input.branchRef) ||
    !selectable(kind, place)
  )
    return null;
  const region = cityRegion(city);
  const base = {
    city: String(city.Description),
    cityRef: input.cityRef!,
    ...(region && { region }),
  };
  if (kind === "branches")
    return {
      ...base,
      branchRef: input.branchRef!,
      destination: String(place.Description),
    };
  const street = String(place.Description);
  const house = input.house!.trim();
  const apartment = input.apartment?.trim() ?? "";
  return {
    ...base,
    streetRef: input.streetRef!,
    street,
    house,
    apartment,
    entrance: input.entrance?.trim() ?? "",
    floor: input.floor?.trim() ?? "",
    destination: `${place.StreetsType ?? ""} ${street}, ${house}${apartment ? `, кв. ${apartment}` : ""}`,
  };
}

const refreshing = new Map<
  string,
  Promise<{ found: boolean; retried: boolean }>
>();

async function refreshEntry(
  kind: DirectoryKind,
  ref: string,
  cityRef: string,
  street: string,
  budget: DeliveryBudget,
) {
  const key = JSON.stringify([kind, ref, cityRef, street]);
  let pending = refreshing.get(key);
  if (!pending) {
    async function refresh() {
      const observedAt = Date.now();
      const properties: Record<string, string> =
        kind === "streets"
          ? { CityRef: cityRef, FindByString: street, Limit: "100" }
          : { Ref: ref, Limit: "1" };
      if (kind === "branches") properties.CityRef = cityRef;
      const rows = await readDirectory(methods[kind], properties, budget);
      const exact = rows.filter(
        (row) =>
          row.Ref === ref &&
          (kind !== "streets" || !row.CityRef || row.CityRef === cityRef),
      );
      await publishRows(
        kind,
        exact,
        observedAt,
        cityRef,
        kind !== "streets" && !exact.length ? ref : undefined,
      );
      return {
        found: exact.some((row) => selectable(kind, row)),
        retried: budget.retried,
      };
    }
    pending = refresh().finally(() => {
      if (refreshing.get(key) === pending) refreshing.delete(key);
    });
    refreshing.set(key, pending);
    budget.signal.addEventListener(
      "abort",
      () => {
        if (refreshing.get(key) === pending) refreshing.delete(key);
      },
      { once: true },
    );
  }
  const result = await pending;
  if (result.retried) budget.retried = true;
  return result.found;
}

export async function resolveDelivery(
  input: DeliveryInput,
  tx?: FirebaseFirestore.Transaction,
) {
  const cityRef = input.cityRef;
  const kind = input.delivery === "courier" ? "streets" : "branches";
  const ref = kind === "streets" ? input.streetRef : input.branchRef;
  if (
    !isDeliveryRef(cityRef) ||
    !isDeliveryRef(ref) ||
    (kind === "streets" && (!input.street || !input.house?.trim()))
  )
    return null;
  const refs = [
    entryRef("cities", cityRef, cityRef),
    entryRef(kind, ref, cityRef),
  ];
  const reader = tx ?? firebaseAdminDatabase();
  const read = async () => {
    const [city, place] = await reader.getAll(...refs);
    const selected = freshRow(place!, kind);
    const scopedMiss = selected?.missing && selected.CityRef !== cityRef;
    return [
      freshRow(city!, "cities"),
      scopedMiss ? undefined : selected,
    ] as const;
  };
  if (tx) {
    const [city, place] = await read().catch((error: unknown) => {
      const failure = new DirectoryFailure("cache", "storage");
      if (
        error instanceof Error &&
        "code" in error &&
        typeof error.code === "number"
      ) {
        // Preserve Firestore transaction retries, including its text-qualified expired transaction.
        const code =
          error.code === 3 && /transaction has expired/.test(error.message)
            ? 10
            : error.code;
        Object.assign(failure, { code });
      }
      throw failure;
    });
    if (!city || !place) throw new DirectoryFailure("cache", "expired");
    return destination(input, kind, city, place);
  }
  const budgetMs = 3000;
  const controller = new AbortController();
  const budget: DeliveryBudget = {
    signal: controller.signal,
    expiresAt: Date.now() + budgetMs,
    retried: false,
  };
  let cacheState = "unavailable";
  async function resolve() {
    let [city, place] = await read();
    cacheState = city && place ? "hit" : city || place ? "partial" : "miss";
    if (
      (city && !selectable("cities", city)) ||
      (place && (!selectable(kind, place) || place.CityRef !== cityRef))
    )
      return null;
    if (city && place) return destination(input, kind, city, place);
    if (!city && !(await refreshEntry("cities", cityRef!, "", "", budget)))
      return null;
    if (
      !place &&
      !(await refreshEntry(
        kind,
        ref!,
        cityRef!,
        kind === "streets" ? input.street! : "",
        budget,
      ))
    )
      return null;
    [city, place] = await read();
    if (!city || !place)
      throw new DirectoryFailure("cache", "unconfirmed", budget.retried);
    return destination(input, kind, city, place);
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new DirectoryFailure("cache", "deadline", budget.retried));
    }, budgetMs);
  });
  try {
    const confirmed = await Promise.race([resolve(), deadline]);
    console.info(
      "[delivery]",
      JSON.stringify({
        stage: "checkout",
        cache: cacheState,
        kind,
        outcome: confirmed ? "confirmed" : "invalid",
        retried: budget.retried,
        elapsedMs: Date.now() - (budget.expiresAt - budgetMs),
      }),
    );
    return confirmed;
  } catch (error) {
    if (error instanceof DirectoryFailure) throw error;
    throw new DirectoryFailure("cache", "storage", budget.retried);
  } finally {
    clearTimeout(timer);
  }
}

export async function verifyTracking(number: string) {
  if (!/^\d{14}$/.test(number) || !process.env.NOVA_POSHTA_API_KEY)
    throw new Error("Invalid tracking number.");
  const response = await fetch("https://api.novaposhta.ua/v2.0/json/", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      apiKey: process.env.NOVA_POSHTA_API_KEY,
      modelName: "TrackingDocument",
      calledMethod: "getStatusDocuments",
      methodProperties: {
        Documents: [{ DocumentNumber: number }],
      },
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error("Tracking unavailable.");
  const data = await response.json();
  const row = data.data?.find(
    (item: Record<string, unknown>) => item.Number === number,
  );
  if (
    data.success !== true ||
    !row ||
    !row.StatusCode ||
    ["2", "3"].includes(String(row.StatusCode))
  )
    throw new Error("Tracking unavailable.");
  return { number, statusCode: String(row.StatusCode), checkedAt: Date.now() };
}
