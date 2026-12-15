import { kyivDay, kyivDayStart } from "./analytics-window.ts";
import { isUtmSource, type UtmSource } from "./attribution.ts";
import { isTestProduct } from "./catalog.ts";
import type { OrderLine } from "./orders.ts";

export const paymentPeriods = [7, 30] as const;

export type PaymentPeriod = (typeof paymentPeriods)[number];
type Source = UtmSource | "unmarked";
type Tally = { count: number; totalMinor: number };

export type PaymentReportRow = {
  status?: string;
  paidAt?: number;
  deliveryRegion?: string;
  cityRef?: string;
  totalMinor?: number;
  source?: unknown;
  demo?: boolean;
  lines?: readonly (Pick<OrderLine, "productId"> &
    Partial<
      Pick<OrderLine, "variantId" | "quantity" | "name" | "weightGrams">
    >)[];
};

export function closedCalendarWindow(period: PaymentPeriod, now = Date.now()) {
  const endDay = kyivDay(now);
  const midnight = Date.parse(endDay + "T00:00:00Z");
  const days = Array.from({ length: period }, (_, index) => {
    const firstDay = new Date(midnight - (period - index) * 86400000)
      .toISOString()
      .slice(0, 10);
    return { firstDay, from: kyivDayStart(firstDay) };
  });
  return { days, from: days[0]!.from, to: kyivDayStart(endDay) };
}

export function summarizePayments(
  rows: readonly PaymentReportRow[],
  window: ReturnType<typeof closedCalendarWindow>,
) {
  const days = new Map(
    window.days.map((day) => [day.firstDay, new Map<Source, Tally>()]),
  );
  const purchases = new Map<
    string,
    { sku: string; name: string; units: number }[]
  >();
  const missingSkuDays = new Set<string>();
  const deliveryRegions = new Map<string, number>();
  const legacyCities = new Map<string, number>();
  let incomplete = false;
  for (const row of rows) {
    if (row.status !== "paid" || row.demo) continue;
    if (!Array.isArray(row.lines) || !row.lines.length) {
      incomplete = true;
      continue;
    }
    if (row.lines.some((line) => isTestProduct({ id: line.productId })))
      continue;
    if (
      !Number.isSafeInteger(row.paidAt) ||
      !Number.isSafeInteger(row.totalMinor) ||
      row.totalMinor! < 0
    ) {
      incomplete = true;
      continue;
    }
    if (row.paidAt! < window.from || row.paidAt! >= window.to) continue;
    const counts = row.deliveryRegion ? deliveryRegions : legacyCities;
    const key = row.deliveryRegion || row.cityRef || "";
    counts.set(key, (counts.get(key) ?? 0) + 1);
    const date = kyivDay(row.paidAt!);
    const items = purchases.get(date) ?? [];
    for (const line of row.lines) {
      if (
        !line.variantId ||
        !Number.isSafeInteger(line.quantity) ||
        line.quantity! <= 0
      ) {
        missingSkuDays.add(date);
        continue;
      }
      items.push({
        sku: line.variantId,
        name:
          line.name && line.weightGrams
            ? line.name + " · " + line.weightGrams + " г"
            : line.name || line.variantId,
        units: line.quantity!,
      });
    }
    purchases.set(date, items);
    const bucket = days.get(date)!;
    const source = isUtmSource(row.source) ? row.source : "unmarked";
    const tally = bucket.get(source) ?? { count: 0, totalMinor: 0 };
    tally.count++;
    tally.totalMinor += row.totalMinor!;
    bucket.set(source, tally);
  }

  function report(period: PaymentPeriod) {
    let count = 0;
    let totalMinor = 0;
    const sources = new Map<Source, Tally>();
    const packs = new Map<
      string,
      { sku: string; name: string; units: number }
    >();
    const series = window.days.slice(-period).map((day) => {
      for (const item of purchases.get(day.firstDay) ?? []) {
        const pack = packs.get(item.sku);
        if (pack) pack.units += item.units;
        else packs.set(item.sku, { ...item });
      }
      let dailyCount = 0;
      let dailyTotal = 0;
      for (const [source, tally] of days.get(day.firstDay)!) {
        dailyCount += tally.count;
        dailyTotal += tally.totalMinor;
        const totals = sources.get(source) ?? { count: 0, totalMinor: 0 };
        totals.count += tally.count;
        totals.totalMinor += tally.totalMinor;
        sources.set(source, totals);
      }
      count += dailyCount;
      totalMinor += dailyTotal;
      return { ...day, count: dailyCount, totalMinor: dailyTotal };
    });
    return {
      count,
      totalMinor,
      packs: [...packs.values()],
      packsPartial: series.some((day) => missingSkuDays.has(day.firstDay)),
      known: count - (sources.get("unmarked")?.count ?? 0),
      series,
      sources: [...sources]
        .map(([source, tally]) => ({ source, ...tally }))
        .sort(
          (a, b) =>
            Number(a.source === "unmarked") - Number(b.source === "unmarked") ||
            b.count - a.count,
        ),
    };
  }
  return {
    incomplete,
    deliveryRegions: [...deliveryRegions],
    legacyCities: [...legacyCities],
    periods: { 7: report(7), 30: report(30) },
  };
}
