import assert from "node:assert/strict";
import test from "node:test";
import { serverModule } from "../helpers/server-module.ts";
import type { readTrafficReport } from "../../src/lib/server/traffic-report.ts";

test("traffic report joins translated SKU rows, checks the reporting timezone and fails separately from payments", async (t) => {
  for (const [key, value] of Object.entries({
    GA4_REPORT_PROPERTY_ID: "123",
    GA4_REPORT_CLIENT_EMAIL: "reader@example.test",
    GA4_REPORT_PRIVATE_KEY: "fixture",
  })) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
  let zone = "Europe/Kyiv";
  let status = 200;
  const row = (dimensions: string[], metrics: string[]) => ({
    dimensionValues: dimensions.map((value) => ({ value })),
    metricValues: metrics.map((value) => ({ value })),
  });
  const send = t.mock.method(
    globalThis,
    "fetch",
    async (url: string, init: RequestInit) => {
      assert.equal(
        url,
        "https://analyticsdata.googleapis.com/v1beta/properties/123:batchRunReports",
      );
      const { requests } = JSON.parse(String(init.body));
      assert.equal(requests.length, 4);
      assert.deepEqual(requests[2].metrics, [
        { name: "itemsViewed" },
        { name: "itemsAddedToCart" },
      ]);
      const reports = [
        { rows: [row(["20261208"], ["5"])], totals: [row([], ["5"])] },
        { rows: [row(["instagram / social"], ["5"])] },
        {
          rows: [
            row(["v1", "Форель", "100 g"], ["4", "2"]),
            row(["v1", "Trout", "100 g"], ["5", "3"]),
          ],
        },
        { rows: [row([], ["2"])] },
      ].map((report) => ({ ...report, metadata: { timeZone: zone } }));
      return new Response(JSON.stringify({ reports }), { status });
    },
  );
  const { readTrafficReport: read } = serverModule<{
    readTrafficReport: typeof readTrafficReport;
  }>("src/lib/server/traffic-report.ts", {
    "google-auth-library": {
      JWT: class {
        async getAccessToken() {
          return { token: "test" };
        }
      },
    },
    "next/cache": { unstable_cache: (callback: unknown) => callback },
  });
  const result = await read(7);
  assert.deepEqual(result.data?.items, [
    { sku: "v1", name: "Форель · 100 г", views: 9, added: 5 },
  ]);
  assert.equal(result.data?.total, 5);
  assert.equal(result.data?.checkouts, 2);
  zone = "UTC";
  assert.equal((await read(30)).error, "unavailable");
  status = 403;
  assert.equal((await read(30)).error, "denied");
  process.env.GA4_REPORT_PROPERTY_ID = "";
  assert.equal((await read(7)).error, "unconfigured");
  assert.equal(send.mock.callCount(), 3);
});
