import assert from "node:assert/strict";
import test from "node:test";
import {
  rankLocations,
  regionLabel,
  unknownPlace,
} from "../../src/domain/geo-report.ts";
import { serverModule } from "../helpers/server-module.ts";
import type { readGeoReport } from "../../src/lib/server/geo-report.ts";
import {
  closedCalendarWindow,
  summarizePayments,
} from "../../src/domain/payment-report.ts";

test("region labels distinguish Kyiv and its oblast and keep missing views out of zeroes", () => {
  assert.equal(regionLabel("Kyiv"), "м. Київ");
  assert.equal(regionLabel("Kyiv Oblast"), "Київська");
  assert.equal(regionLabel("Київська область"), "Київська");
  assert.equal(regionLabel("Odesa Oblast"), "Одеська");
  assert.equal(regionLabel("(not set)"), unknownPlace);
  const sales = new Map([["Львівська", 2]]);
  assert.equal(rankLocations(null, sales)[0]!.views, null);
  assert.equal(rankLocations(new Map(), sales, true)[0]!.views, null);
  assert.equal(rankLocations(new Map(), sales)[0]!.views, 0);
  assert.equal(
    rankLocations(new Map([["Київська", 1]]), null)[0]!.orders,
    null,
  );
});

test("only confirmed real orders contribute exactly once to the monthly destination totals", () => {
  const win = closedCalendarWindow(30);
  const paid = {
    paidAt: win.to - 1,
    status: "paid",
    totalMinor: 7000,
    lines: [{ productId: "trout", quantity: 8 }],
  };
  const data = summarizePayments(
    [
      { ...paid, deliveryRegion: "Київська", cityRef: "unused" },
      { ...paid, cityRef: "historic" },
      { ...paid },
      { ...paid, paidAt: win.to },
      { ...paid, demo: true },
      { ...paid, status: "refunded" },
      { ...paid, lines: [{ productId: "checkout-test" }] },
    ],
    win,
  );
  assert.deepEqual(data.deliveryRegions, [["Київська", 1]]);
  assert.deepEqual(data.legacyCities, [
    ["historic", 1],
    ["", 1],
  ]);
  assert.equal(data.periods[30].count, 3);
});

test("geography batches two view reports and preserves independent coverage when GA4 fails", async () => {
  let deny = false;
  const ref = "8d5a980d-391c-11dd-90d9-001a92567626";
  const { readGeoReport: read } = serverModule<{
    readGeoReport: typeof readGeoReport;
  }>("src/lib/server/geo-report.ts", {
    "next/cache": { unstable_cache: (f: unknown) => f },
    "./ga4-reports": {
      reportConfig: () => ({ property: "fixture", email: "dev" }),
      reportRequest: (
        first: string,
        last: string,
        dimensions: string[],
        metrics: string[],
      ) => ({ first, last, dimensions, metrics }),
      metric: Number,
      limited: () => false,
      runReports: async (
        _property: string,
        _email: string,
        requests: {
          dimensions: string[];
          metrics: string[];
          dimensionFilter?: {
            filter: { fieldName: string; stringFilter: { value: string } };
          };
        }[],
      ) => {
        assert.deepEqual(
          requests.map((r) => r.dimensions),
          [["countryId"], ["region"]],
        );
        assert.deepEqual(requests[1]!.metrics, ["screenPageViews"]);
        assert.equal(
          requests[1]!.dimensionFilter!.filter.fieldName,
          "countryId",
        );
        assert.equal(
          requests[1]!.dimensionFilter!.filter.stringFilter.value,
          "UA",
        );
        if (deny) throw Error("denied");
        return ["UA", "Kyiv Oblast"].map((value) => ({
          rows: [
            { dimensionValues: [{ value }], metricValues: [{ value: "12" }] },
          ],
        }));
      },
    },
    "./payment-report": {
      readPaymentReport: async () => ({
        deliveryRegions: [["Київська", 1]],
        legacyCities: [
          [ref, 2],
          ["", 1],
        ],
      }),
    },
    "./delivery/nova-poshta": {
      readDeliveryRegion: async (city: string) => {
        assert.equal(city, ref);
        return "Київ";
      },
    },
  });
  const data = await read();
  assert.deepEqual(data.countries, [{ name: "Україна", views: 12 }]);
  assert.deepEqual(data.regions, [
    { name: "Київська", views: 12, orders: 1 },
    { name: "м. Київ", views: 0, orders: 2 },
    { name: unknownPlace, views: 0, orders: 1 },
  ]);
  deny = true;
  const missing = await read();
  assert.equal(missing.hasViews, false);
  assert.equal(missing.hasOrders, true);
  assert.ok(missing.regions.every((row) => row.views === null));
});

test("legacy lookups keep every paid order, including a retryable carrier failure", async () => {
  const cities = Array.from({ length: 12 }, (_, i) => [
    "00000000-0000-0000-0000-" + String(i).padStart(12, "0"),
    1,
  ]);
  let retry = true;
  const { readGeoReport: read } = serverModule<{
    readGeoReport: typeof readGeoReport;
  }>("src/lib/server/geo-report.ts", {
    "next/cache": { unstable_cache: (f: unknown) => f },
    "./ga4-reports": { reportConfig: () => null },
    "./payment-report": {
      readPaymentReport: async () => ({
        deliveryRegions: [],
        legacyCities: cities,
      }),
    },
    "./delivery/nova-poshta": {
      readDeliveryRegion: async (ref: string) => {
        if (retry && ref === cities[0]![0]) throw Error("timeout");
        return "Одеська";
      },
    },
  });
  const partial = await read();
  assert.equal(partial.pendingOrders, 1);
  assert.deepEqual(
    partial.regions.map((r) => r.orders),
    [11, 1],
  );
  retry = false;
  const complete = await read();
  assert.equal(complete.pendingOrders, 0);
  assert.deepEqual(complete.regions, [
    { name: "Одеська", views: null, orders: 12 },
  ]);
});
