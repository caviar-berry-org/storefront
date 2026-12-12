import "server-only";
import { unstable_cache } from "next/cache";
import { isDeliveryRef } from "@/domain/delivery";
import { rankLocations, regionLabel, unknownPlace } from "@/domain/geo-report";
import { closedCalendarWindow } from "@/domain/payment-report";
import { readDeliveryRegion } from "./delivery/nova-poshta";
import {
  limited,
  metric,
  reportConfig,
  reportRequest,
  runReports,
} from "./ga4-reports";
import { readPaymentReport } from "./payment-report";

const countryNames = new Intl.DisplayNames("uk", { type: "region" });
const geoViews = unstable_cache(
  async (property: string, email: string, first: string, last: string) => {
    const request = (dimension: string) => ({
      ...reportRequest(first, last, [dimension], ["screenPageViews"]),
      orderBys: [{ metric: { metricName: "screenPageViews" }, desc: true }],
    });
    const [countries, regions] = await runReports(property, email, [
      request("countryId"),
      {
        ...request("region"),
        dimensionFilter: {
          filter: {
            fieldName: "countryId",
            stringFilter: { matchType: "EXACT", value: "UA" },
          },
        },
      },
    ]);
    function counts(
      report: NonNullable<typeof countries>,
      label: (value: string) => string,
    ) {
      const names = new Map<string, number>();
      for (const row of report.rows ?? []) {
        const name = label(row.dimensionValues?.[0]?.value ?? "");
        names.set(
          name,
          (names.get(name) ?? 0) + metric(row.metricValues[0]?.value),
        );
      }
      return { rows: [...names], limited: limited(report) };
    }
    return {
      countries: counts(countries!, (code) =>
        /^[A-Z]{2}$/.test(code)
          ? (countryNames.of(code) ?? code)
          : unknownPlace,
      ),
      regions: counts(regions!, regionLabel),
    };
  },
  ["staff-ga4-geography-v1", process.env.APP_ENV ?? ""],
  { revalidate: 43200 },
);

async function deliveryCounts(window: ReturnType<typeof closedCalendarWindow>) {
  const report = await readPaymentReport(window);
  if ("error" in report) return null;
  const totals = new Map<string, number>();
  const add = (region: string | null, count: number) => {
    const name = regionLabel(region ?? "");
    totals.set(name, (totals.get(name) ?? 0) + count);
  };
  for (const [region, n] of report.deliveryRegions) add(region, n);
  // Prioritize the busiest legacy destinations within the interactive request budget.
  const cities = [...report.legacyCities].sort((a, b) => b[1] - a[1]);
  const deadline = Date.now() + 2500;
  let pending = 0;
  for (let i = 0; i < cities.length; i += 4) {
    await Promise.all(
      cities.slice(i, i + 4).map(async ([ref, n]) => {
        let region: string | null = null;
        if (isDeliveryRef(ref)) {
          if (Date.now() >= deadline) pending += n;
          else {
            try {
              region = await readDeliveryRegion(ref);
            } catch {
              pending += n;
            }
          }
        }
        add(region, n);
      }),
    );
  }
  return { totals, pending };
}

export async function readGeoReport() {
  const window = closedCalendarWindow(30);
  const first = window.days[0]!.firstDay,
    last = window.days.at(-1)!.firstDay;
  const config = reportConfig();
  const [ga, sales] = await Promise.all([
    config
      ? geoViews(config.property, config.email, first, last).catch(() => null)
      : null,
    deliveryCounts(window).catch(() => null),
  ]);
  return {
    first,
    last,
    countries: rankLocations(ga ? new Map(ga.countries.rows) : null),
    regions: rankLocations(
      ga ? new Map(ga.regions.rows) : null,
      sales?.totals ?? null,
      ga?.regions.limited,
    ),
    hasViews: !!ga,
    hasOrders: !!sales,
    pendingOrders: sales?.pending ?? 0,
    limitedViews: !!(ga?.countries.limited || ga?.regions.limited),
  };
}
