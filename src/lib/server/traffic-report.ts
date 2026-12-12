import "server-only";

import {
  limited,
  metric,
  reportConfig,
  reportRequest,
  runReports,
} from "./ga4-reports";
import { unstable_cache } from "next/cache";
import {
  closedCalendarWindow,
  type PaymentPeriod,
} from "@/domain/payment-report";

const cached = unstable_cache(
  async (property: string, email: string, first: string, last: string) => {
    const report = (dimensions: string[], metrics: string[]) =>
      reportRequest(first, last, dimensions, metrics);
    const requests = [
      { ...report(["date"], ["sessions"]), metricAggregations: ["TOTAL"] },
      report(["sessionSourceMedium"], ["sessions"]),
      report(
        ["itemId", "itemName", "itemVariant"],
        ["itemsViewed", "itemsAddedToCart"],
      ),
      report([], ["checkouts"]),
    ];
    const reports = await runReports(property, email, requests);
    const [days, sources, items, checkout] = reports;
    const daily = (days!.rows ?? []).map((r) => ({
      day: r.dimensionValues![0]!.value,
      value: metric(r.metricValues[0]?.value),
    }));
    const packs = new Map<
      string,
      { sku: string; name: string; views: number; added: number }
    >();
    for (const row of items!.rows ?? []) {
      const [id, name, variant] = row.dimensionValues ?? [];
      if (!id?.value) throw new Error("Missing SKU");
      const pack = packs.get(id.value) ?? {
        sku: id.value,
        name:
          [name?.value, variant?.value?.replace(/ g$/, " г")]
            .filter(Boolean)
            .join(" · ") || id.value,
        views: 0,
        added: 0,
      };
      pack.views += metric(row.metricValues[0]?.value);
      pack.added += metric(row.metricValues[1]?.value);
      packs.set(id.value, pack);
    }
    return {
      at: Date.now(),
      daily,
      total: metric(
        days!.totals?.[0]?.metricValues[0]?.value ??
          (daily.length ? undefined : "0"),
      ),
      sources: (sources!.rows ?? [])
        .map((r) => ({
          name: r.dimensionValues![0]!.value,
          count: metric(r.metricValues[0]?.value),
        }))
        .sort((a, b) => b.count - a.count),
      items: [...packs.values()],
      checkouts: metric(checkout!.rows?.[0]?.metricValues[0]?.value ?? "0"),
      partial: reports.some(limited),
    };
  },
  ["staff-ga4-v1", process.env.APP_ENV ?? ""],
  { revalidate: 43200 },
);

export async function readTrafficReport(period: PaymentPeriod) {
  const config = reportConfig();
  if (!config) return { error: "unconfigured" } as const;
  const { property, email } = config;
  const window = closedCalendarWindow(period);
  try {
    return {
      data: await cached(
        property,
        email,
        window.days[0]!.firstDay,
        window.days.at(-1)!.firstDay,
      ),
      to: window.to,
    };
  } catch (error) {
    return {
      error:
        error instanceof Error && error.message === "denied"
          ? "denied"
          : "unavailable",
    } as const;
  }
}
