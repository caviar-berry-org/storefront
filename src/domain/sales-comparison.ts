import { kyivDay } from "./analytics-window.ts";
import { isTestProduct } from "./catalog.ts";
import type { OrderLine } from "./orders.ts";
import type { closedCalendarWindow } from "./payment-report.ts";

export type Sale = {
  paidAt: number;
  status: string;
  demo?: boolean;
  totalMinor: number;
  lines: OrderLine[];
  orderStatus?: string;
  inventoryState?: string;
};

export function paidSale(row: Sale) {
  return (
    row.status === "paid" &&
    !row.demo &&
    Number.isSafeInteger(row.paidAt) &&
    Number.isSafeInteger(row.totalMinor) &&
    row.totalMinor >= 0 &&
    Array.isArray(row.lines) &&
    row.lines.length > 0 &&
    !row.lines.some((line) => isTestProduct({ id: line.productId }))
  );
}

export function lineAmount(line: OrderLine) {
  const discount = line.discountMinor ?? 0;
  const amount = line.unitPriceMinor * line.quantity - discount;
  if (
    !line.variantId ||
    !Number.isSafeInteger(line.quantity) ||
    line.quantity < 1 ||
    !Number.isSafeInteger(line.unitPriceMinor) ||
    !Number.isSafeInteger(discount) ||
    discount < 0 ||
    !Number.isSafeInteger(amount) ||
    amount < 0
  )
    return null;
  return amount;
}

export function compareSales(
  rows: Sale[],
  window: ReturnType<typeof closedCalendarWindow>,
) {
  const days = window.days.slice(-14).map(({ firstDay }) => ({
    day: firstDay,
    count: 0,
    total: 0,
    largest: 0,
    flags: 0,
  }));
  const byDay = new Map(days.map((day, i) => [day.day, i]));
  const goods = new Map<
    string,
    {
      sku: string;
      name: string;
      before: number;
      now: number;
      beforeQty: number;
      nowQty: number;
    }
  >();
  let incomplete = false;
  for (const row of rows) {
    const i = byDay.get(kyivDay(row.paidAt));
    if (i === undefined) continue;
    const d = days[i]!;
    d.count++;
    d.total += row.totalMinor;
    d.largest = Math.max(d.largest, row.totalMinor);
    if (row.orderStatus === "cancelled" || row.orderStatus === "dispute")
      d.flags++;
    for (const line of row.lines) {
      const amount = lineAmount(line);
      if (amount === null) {
        incomplete = true;
        continue;
      }
      const sku = line.variantId;
      const item = goods.get(sku) ?? {
        sku,
        name:
          line.name + (line.weightGrams ? " · " + line.weightGrams + " г" : ""),
        before: 0,
        now: 0,
        beforeQty: 0,
        nowQty: 0,
      };
      item[i < 7 ? "before" : "now"] += amount;
      item[i < 7 ? "beforeQty" : "nowQty"] += line.quantity;
      goods.set(sku, item);
    }
  }
  function week(part: typeof days) {
    const total = part.reduce((n, d) => n + d.total, 0);
    const count = part.reduce((n, d) => n + d.count, 0);
    const largest = Math.max(...part.map((d) => d.largest));
    return {
      days: part,
      count,
      total,
      mean: count ? total / count : null,
      largest,
      share: total ? largest / total : null,
      flags: part.reduce((n, d) => n + d.flags, 0),
    };
  }
  return {
    before: week(days.slice(0, 7)),
    now: week(days.slice(7)),
    goods: incomplete
      ? null
      : [...goods.values()].sort(
          (a, b) => Math.abs(b.now - b.before) - Math.abs(a.now - a.before),
        ),
  };
}

export function difference(
  before: number | null,
  now: number | null,
  share = false,
) {
  if (before === null || now === null) return null;
  const delta = now - before;
  return { delta, rate: share ? delta : before ? delta / before : null };
}
