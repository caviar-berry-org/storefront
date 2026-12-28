import "server-only";
import { unstable_cache } from "next/cache";
import { isDeliveryRef, type DeliveryOption } from "@/domain/delivery";
import { publishRows, selectable } from "./directory-cache";
import {
  DirectoryFailure,
  readDirectory,
  type CarrierRow,
} from "./directory-client";

async function cacheSearch(...args: Parameters<typeof publishRows>) {
  try {
    await publishRows(...args);
  } catch (error) {
    const code =
      error instanceof Error && "code" in error ? error.code : undefined;
    throw new DirectoryFailure(
      "cache",
      "storage",
      false,
      undefined,
      undefined,
      typeof code === "number" ? code : undefined,
    );
  }
}

function normalize(value: string) {
  return value
    .trim()
    .replace(/\s+/gu, " ")
    .replace(/[’‘ʼ`]/gu, "'");
}

function cityName(row: CarrierRow) {
  return String(row.Description).split("(")[0]!.trim();
}

const districts = unstable_cache(
  async (name: string) => {
    const [result] = await readDirectory(
      "searchSettlements",
      { CityName: name, Limit: "100", Page: "1" },
      "supplement",
    );
    const addresses: CarrierRow[] = Array.isArray(result?.Addresses)
      ? result.Addresses
      : [];
    return addresses
      .filter(
        (a) =>
          a?.MainDescription === name &&
          isDeliveryRef(a.DeliveryCity) &&
          typeof a.Present === "string" &&
          typeof a.Region === "string" &&
          a.Region.trim() &&
          a.Present.includes(a.Region) &&
          a.Present.includes(name),
      )
      .map((a) => ({
        city: a.DeliveryCity,
        area: a.Area,
        label: String(a.Present).trim(),
      }));
  },
  ["nova-districts-v1"],
  { revalidate: 86400 },
);

const cities = unstable_cache(
  async (query: string) => {
    const observedAt = Date.now();
    const props = { FindByString: query, Limit: "100" };
    const rows = await readDirectory("getCities", { ...props, Page: "1" });
    const exact = (row: CarrierRow) =>
      normalize(cityName(row)).toLowerCase() === query.toLowerCase();
    const matches = rows.filter((row, i) => i < 20 || exact(row));
    if (rows.length === 100 && exact(rows[99]!)) {
      const next = await readDirectory(
        "getCities",
        { ...props, Page: "2" },
        "supplement",
      ).catch(() => []);
      const seen = new Set(rows.map((row) => row.Ref));
      matches.push(...next.filter((row) => exact(row) && !seen.has(row.Ref)));
    }
    await cacheSearch("cities", matches, observedAt);
    return matches.filter(
      (r) => isDeliveryRef(r.Ref) && selectable("cities", r),
    );
  },
  ["nova-cities-v3"],
  { revalidate: 86400 },
);

async function cityOptions(query: string): Promise<DeliveryOption[]> {
  let rows = await cities(query);
  const parts = query.match(
    /^(.+?)(?:,\s*|\s+)([а-яіїєґ-]+(?:ська|цька|зька))(?:\s+обл\.?)?$/iu,
  );
  if (!rows.length && parts && parts[1]!.length >= 2) {
    rows = (await cities(parts[1]!)).filter(
      (r) =>
        String(r.AreaDescription).toLowerCase() === parts[2]!.toLowerCase(),
    );
  }
  const group = (row: CarrierRow) => cityName(row) + ", " + row.AreaDescription;
  const groups = Map.groupBy(rows, group);
  const ambiguous = rows.find(
    (r) => r.AreaDescription && groups.get(group(r))!.length > 1,
  );
  const name = ambiguous && cityName(ambiguous);
  const areas = name ? await districts(name).catch(() => []) : [];
  return rows.map((row) => {
    const description = String(row.Description);
    const original =
      description + (row.AreaDescription ? ", " + row.AreaDescription : "");
    const ref = String(row.Ref);
    if (name && cityName(row) === name && groups.get(group(row))!.length > 1) {
      const matches = areas.filter(
        (a) => a.city === ref && a.area === row.AreaDescription,
      );
      const label = matches[0]?.label;
      if (
        matches.length === 1 &&
        label &&
        label.length <= 120 &&
        !areas.some((a) => a.city !== ref && a.label === label)
      )
        return { ref, label };
    }
    return { ref, label: original.length <= 120 ? original : description };
  });
}

const branches = unstable_cache(
  async (cityRef: string, query: string) => {
    const observedAt = Date.now();
    const props = {
      CityRef: cityRef,
      Page: "1",
      Limit: "100",
      TypeOfWarehouse: "",
    };
    const rows = await readDirectory("getWarehouses", {
      ...props,
      FindByString: query,
    });
    const number = /^\d{1,6}$/.test(query) ? query : "";
    const exact = (row: CarrierRow) =>
      row.CityRef === cityRef && String(row.Number) === number;
    if (number && rows.length === 100 && !rows.some(exact)) {
      const extra = await readDirectory(
        "getWarehouses",
        { ...props, FindByString: "", WarehouseId: number },
        "supplement",
      ).catch(() => []);
      rows.push(...extra.filter(exact));
    }
    await cacheSearch("branches", rows, observedAt, cityRef);
    if (number) rows.sort((a, b) => Number(exact(b)) - Number(exact(a)));
    return rows
      .filter(
        (r) =>
          isDeliveryRef(r.Ref) &&
          r.CityRef === cityRef &&
          selectable("branches", r),
      )
      .map((r) => ({
        ref: String(r.Ref),
        label: String(r.Description),
        cityRef,
      }));
  },
  ["nova-branches-v3"],
  { revalidate: 600 },
);

const streetTypes: Record<string, string> = {
  вул: "вулиця",
  просп: "проспект",
  "пр-т": "проспект",
  пров: "провулок",
  "б-р": "бульвар",
  бул: "бульвар",
  пл: "площа",
  наб: "набережна",
  ш: "шосе",
};
function streetType(value: unknown) {
  const key = String(value).trim().toLowerCase().replace(/\.$/u, "");
  return streetTypes[key] ?? key;
}

async function streets(
  cityRef: string,
  query: string,
): Promise<DeliveryOption[]> {
  const prefix = query.match(
    /^(вул(?:иця)?|просп(?:ект)?|пр-т|пров(?:улок)?|б-р|бул(?:ьвар)?|пл(?:оща)?|наб(?:ережна)?|ш(?:осе)?)(?:\.\s*|\s+)(.*)$/iu,
  );
  const name = prefix ? prefix[2]!.trim() : query;
  if (name.length < 2) return [];
  const observedAt = Date.now();
  const lookup = (value: string, mode: "search" | "supplement" = "search") =>
    readDirectory(
      "getStreet",
      {
        FindByString: value,
        Limit: "50",
        CityRef: cityRef,
      },
      mode,
    );
  const valid = (r: CarrierRow) =>
    isDeliveryRef(r.Ref) &&
    selectable("streets", r) &&
    (!r.CityRef || r.CityRef === cityRef) &&
    (!prefix || streetType(prefix[1]) === streetType(r.StreetsType));
  let rows = (await lookup(name)).filter(valid);
  const words = name.split(" ");
  const last = words.at(-1)!;
  if (!rows.length && words.length >= 2 && last.length >= 3) {
    rows = (await lookup(last, "supplement")).filter((r) => {
      const description = normalize(String(r.Description)).toLowerCase();
      return (
        valid(r) &&
        words.every((word) => description.includes(word.toLowerCase()))
      );
    });
  }
  await cacheSearch("streets", rows, observedAt, cityRef);
  return rows.map((r) => {
    const street = String(r.Description);
    return {
      ref: String(r.Ref),
      cityRef,
      street,
      label: [r.StreetsType, street].filter(Boolean).join(" "),
    };
  });
}

export async function deliveryOptions(
  kind: string,
  input: string,
  cityRef?: string,
): Promise<DeliveryOption[]> {
  const query = normalize(input);
  if (kind === "cities") return cityOptions(query);
  if (!isDeliveryRef(cityRef)) throw new Error("Invalid delivery query.");
  if (kind === "branches")
    return branches(cityRef, query.replace(/^№\s*(?=\d+$)/u, ""));
  if (kind === "streets") return streets(cityRef, query);
  throw new Error("Invalid delivery query.");
}
