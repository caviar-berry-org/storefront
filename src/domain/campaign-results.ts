import { promoExtraLimit } from "./promo-sets.ts";
import { shiftDate } from "./report-days.ts";
import { kyivDayStart } from "./analytics-window.ts";
import { isTestProduct } from "./catalog.ts";
import { lineAmount, paidSale, type Sale } from "./sales-comparison.ts";
import type { PromoCampaign } from "./promo-campaign.ts";
import type { OrderLine } from "./orders.ts";

type Campaign = Pick<PromoCampaign, "id" | "startsOn" | "endsOn">;
type SetLine = Extract<OrderLine, { kind: "promo-sets" }>;
function campaignId(line: SetLine) {
  try {
    const parts: unknown = JSON.parse(line.version);
    if (!Array.isArray(parts)) return null;
    const [id, items, ...extras] = parts;
    const legacy =
      extras.length === 2 &&
      extras.every((g) => g === null || typeof g === "string");
    const multiple =
      extras.length >= 2 &&
      extras.length <= promoExtraLimit &&
      extras.every(
        (pair) =>
          Array.isArray(pair) &&
          pair.length === 2 &&
          pair.every(
            (label) => typeof label === "string" && label.trim() !== "",
          ),
      );
    if (
      typeof id !== "string" ||
      !id ||
      !Array.isArray(items) ||
      !items.length ||
      items.length !== line.items?.length ||
      (!legacy && !multiple)
    )
      return null;
    return items.every(
      (tuple, i) =>
        Array.isArray(tuple) &&
        tuple.length === 3 &&
        typeof tuple[0] === "string" &&
        tuple[0] === line.items[i]?.variantId &&
        tuple[1] === line.items[i]?.quantity &&
        tuple[2] === line.items[i]?.weightGrams &&
        Number.isSafeInteger(tuple[1]) &&
        tuple[1] > 0 &&
        Number.isSafeInteger(tuple[2]) &&
        tuple[2] > 0,
    )
      ? id
      : null;
  } catch {
    return null;
  }
}
export function campaignResults(
  c: Campaign,
  today: string,
  offers: { id: string; name: string; archived?: boolean; paused?: boolean }[],
  orders: (Sale & { createdAt: number })[],
) {
  const end = today < c.endsOn ? today : c.endsOn;
  const last = end === today ? shiftDate(today, -1) : end;
  const first = shiftDate(last, -6);
  function period(start: string, finish: string) {
    const from = kyivDayStart(start),
      to = kyivDayStart(shiftDate(finish, 1));
    const entry = (name: string, archived = false, paused = false) => ({
      name,
      archived,
      paused: !archived && paused,
      units: 0,
      amount: 0,
      orders: 0,
      versions: new Set<string>(),
    });
    const map = new Map(
      offers.map((r) => [r.id, entry(r.name, r.archived, r.paused)]),
    );
    let count = 0,
      units = 0,
      amount = 0;
    for (const row of orders) {
      if (
        row.createdAt < from ||
        row.createdAt >= to ||
        row.demo ||
        row.status !== "paid"
      )
        continue;
      if (!Array.isArray(row.lines) || !row.lines.length) return null;
      if (row.lines.some((l) => isTestProduct({ id: l.productId }))) continue;
      const seen = new Set<string>();
      for (const line of row.lines) {
        if (line.kind !== "promo-sets") continue;
        const id = campaignId(line);
        if (!id) return null;
        if (id !== c.id) continue;
        const value = lineAmount(line);
        if (value === null || !paidSale(row) || !line.productId) return null;
        const item = map.get(line.productId) ?? entry(line.name, true);
        if (!seen.has(line.productId)) item.orders++;
        seen.add(line.productId);
        item.versions.add(line.version);
        item.units += line.quantity;
        item.amount += value;
        amount += value;
        units += line.quantity;
        map.set(line.productId, item);
      }
      if (seen.size) count++;
    }
    return {
      start,
      finish,
      units,
      amount,
      count,
      rows: [...map].map(([id, row]) => ({
        id,
        ...row,
        versions: row.versions.size,
      })),
    };
  }
  const full = period(c.startsOn, end);
  const recent =
    first >= c.startsOn && (first !== c.startsOn || last !== end)
      ? period(first, last)
      : null;
  return full
    ? { full, recent, startsOn: c.startsOn, endsOn: c.endsOn, today }
    : null;
}
