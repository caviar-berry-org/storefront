import "server-only";

import { JWT } from "google-auth-library";
import { unstable_cache } from "next/cache";
import {
  closedCalendarWindow,
  type PaymentPeriod,
} from "@/domain/payment-report";

type Report = {
  rows?: {
    dimensionValues?: { value: string }[];
    metricValues: { value: string }[];
  }[];
  totals?: { metricValues: { value: string }[] }[];
  rowCount?: number;
  metadata?: {
    timeZone?: string;
    subjectToThresholding?: boolean;
    dataLossFromOtherRow?: boolean;
    samplingMetadatas?: unknown[];
  };
};

function metric(value: string | undefined) {
  if (!value || !/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)))
    throw new Error("Invalid metric");
  return Number(value);
}

const cached = unstable_cache(
  async (property: string, email: string, first: string, last: string) => {
    const auth = new JWT({
      email,
      key: process.env.GA4_REPORT_PRIVATE_KEY!.replace(/\\n/g, "\n"),
      scopes: ["https://www.googleapis.com/auth/analytics.readonly"],
    });
    const { token } = await auth.getAccessToken();
    if (!token) throw new Error("Missing access token");
    const report = (dimensions: string[], metrics: string[]) => ({
      dateRanges: [{ startDate: first, endDate: last }],
      dimensions: dimensions.map((name) => ({ name })),
      metrics: metrics.map((name) => ({ name })),
      limit: "1000",
    });
    const requests = [
      { ...report(["date"], ["sessions"]), metricAggregations: ["TOTAL"] },
      report(["sessionSourceMedium"], ["sessions"]),
      report(
        ["itemId", "itemName", "itemVariant"],
        ["itemsViewed", "itemsAddedToCart"],
      ),
      report([], ["checkouts"]),
    ];
    const response = await fetch(
      "https://analyticsdata.googleapis.com/v1beta/properties/" +
        property +
        ":batchRunReports",
      {
        method: "POST",
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
        headers: {
          Authorization: "Bearer " + token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ requests }),
      },
    );
    if (!response.ok)
      throw new Error(response.status === 403 ? "denied" : "unavailable");
    const { reports }: { reports: Report[] } = await response.json();
    if (
      reports.length !== 4 ||
      reports.some(
        (r) =>
          !["Europe/Kyiv", "Europe/Kiev"].includes(r.metadata?.timeZone ?? ""),
      )
    )
      throw new Error("Invalid report window");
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
      partial: reports.some(
        (r) =>
          (r.rowCount ?? 0) > (r.rows?.length ?? 0) ||
          r.metadata?.subjectToThresholding ||
          r.metadata?.dataLossFromOtherRow ||
          r.metadata?.samplingMetadatas?.length,
      ),
    };
  },
  ["staff-ga4-v1", process.env.APP_ENV ?? ""],
  { revalidate: 43200 },
);

export async function readTrafficReport(period: PaymentPeriod) {
  const property = process.env.GA4_REPORT_PROPERTY_ID;
  const email = process.env.GA4_REPORT_CLIENT_EMAIL;
  if (
    !property ||
    !/^\d+$/.test(property) ||
    !email ||
    !process.env.GA4_REPORT_PRIVATE_KEY
  )
    return { error: "unconfigured" } as const;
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
