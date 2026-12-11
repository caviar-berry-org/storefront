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
  totalMinor?: number;
  source?: unknown;
  demo?: boolean;
  lines?: readonly Pick<OrderLine, "productId">[];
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
    const bucket = days.get(kyivDay(row.paidAt!))!;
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
    const series = window.days.slice(-period).map((day) => {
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
  return { incomplete, periods: { 7: report(7), 30: report(30) } };
}
