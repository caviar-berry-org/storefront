import assert from "node:assert/strict";
import test from "node:test";
import {
  closedCalendarWindow,
  summarizePayments,
  type PaymentReportRow,
} from "../../src/domain/payment-report.ts";
import { serverModule } from "../helpers/server-module.ts";

test("closed payment windows have exactly seven calendar days across a DST change", () => {
  const window = closedCalendarWindow(7, Date.parse("2026-03-30T10:00:00Z"));
  assert.equal(window.days[0]!.firstDay, "2026-03-23");
  assert.equal(window.days.at(-1)!.firstDay, "2026-03-29");
  assert.equal(window.days.length, 7);
  assert.equal(window.to - window.from, 167 * 3600000);
});

test("one payment cohort supplies both periods and balances the attribution denominator", () => {
  const now = Date.parse("2026-12-11T13:00:00Z");
  const month = closedCalendarWindow(30, now);
  const week = closedCalendarWindow(7, now);
  const paid: PaymentReportRow = {
    status: "paid",
    paidAt: week.from,
    source: "instagram",
    lines: [{ productId: "trout" }],
    totalMinor: 175001,
  };
  const result = summarizePayments(
    [
      { ...paid, paidAt: month.from, source: "unknown", totalMinor: 20002 },
      paid,
      { ...paid, paidAt: week.from - 1, source: undefined },
      { ...paid, paidAt: month.to - 1, source: undefined },
      { ...paid, paidAt: month.to },
      { ...paid, paidAt: month.from - 1 },
      { ...paid, status: "refunded" },
      { ...paid, status: "pending" },
      { ...paid, demo: true },
      { ...paid, lines: [...paid.lines!, { productId: "checkout-test" }] },
    ],
    month,
  );
  assert.equal(result.incomplete, false);
  assert.equal(result.periods[7].count, 2);
  assert.equal(result.periods[7].totalMinor, 350002);
  assert.equal(result.periods[7].known, 1);
  assert.equal(result.periods[30].count, 4);
  assert.equal(result.periods[30].totalMinor, 545005);
  assert.deepEqual(result.periods[30].sources, [
    { source: "instagram", count: 1, totalMinor: 175001 },
    { source: "unmarked", count: 3, totalMinor: 370004 },
  ]);
  assert.equal(summarizePayments([], month).periods[30].count, 0);
  assert.equal(
    summarizePayments([{ ...paid, totalMinor: undefined }], month).incomplete,
    true,
  );
});

test("the report authorizes staff before accessing the server snapshot", async () => {
  let authorized = false;
  let reads = 0;
  let catalogReads = 0;
  const { loadDashboardPayments } = serverModule<{
    loadDashboardPayments(): Promise<unknown>;
  }>("src/app/(staff)/admin/analytics-actions.ts", {
    "@/lib/server/staff-session": {
      getStaffSession: async () => (authorized ? { role: "manager" } : null),
    },
    "@/lib/server/catalog/storefront": {
      storefrontCaviar: async () => {
        catalogReads++;
        return [
          {
            id: "trout",
            name: "Форель",
            variants: [{ id: "trout-100", weightGrams: 100 }],
          },
          { id: "checkout-test", variants: [{ id: "test", weightGrams: 1 }] },
        ];
      },
    },
    "@/lib/server/payment-report": {
      readPaymentReport: async () => {
        reads++;
        return { at: 42, to: 99, periods: {}, legacyCities: [["private", 1]] };
      },
    },
  });
  assert.deepEqual(await loadDashboardPayments(), {
    error: "session",
    catalog: null,
  });
  assert.equal(catalogReads, 0);
  assert.equal(reads, 0);
  authorized = true;
  assert.deepEqual(await loadDashboardPayments(), {
    at: 42,
    to: 99,
    periods: {},
    catalog: [{ sku: "trout-100", productId: "trout", name: "Форель · 100 г" }],
  });
  assert.equal(reads, 1);
});

test("paid pack quantities share a single payment cohort across both calendar windows", () => {
  const window = closedCalendarWindow(30);
  const paid = {
    paidAt: window.to - 1,
    status: "paid",
    totalMinor: 9700,
    lines: [
      {
        productId: "trout",
        variantId: "trout-100",
        quantity: 3,
        name: "Форель",
        weightGrams: 100,
      },
    ],
  };
  const result = summarizePayments(
    [
      paid,
      { ...paid, paidAt: window.from },
      { ...paid, status: "refunded" },
      { ...paid, paidAt: window.from, lines: [{ productId: "legacy" }] },
    ],
    window,
  );
  assert.deepEqual(result.periods[7].packs, [
    { sku: "trout-100", name: "Форель · 100 г", units: 3 },
  ]);
  assert.equal(result.periods[30].packs[0]?.units, 6);
  assert.equal(result.periods[30].packsPartial, true);
  assert.equal(result.periods[7].packsPartial, false);
});
