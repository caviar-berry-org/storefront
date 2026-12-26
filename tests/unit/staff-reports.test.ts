import test from "node:test";
import assert from "node:assert/strict";
import { serverModule } from "../helpers/server-module.ts";
import { closedCalendarWindow } from "../../src/domain/payment-report.ts";
import {
  compareSales,
  difference,
  paidSale,
  type Sale,
} from "../../src/domain/sales-comparison.ts";
import {
  stockMovements,
  speedRows,
  type PackStock,
} from "../../src/domain/stock-speed.ts";
import { campaignResults } from "../../src/domain/campaign-results.ts";
import {
  demandSummary,
  type DemandLabels,
} from "../../src/domain/restock-demand.ts";
import { kyivDayStart } from "../../src/domain/analytics-window.ts";

const today = "2026-12-20";
const end = kyivDayStart(today);
const window = closedCalendarWindow(30, end);
const days = window.days.map((d) => d.firstDay);
const jar = {
  variantId: "trout-100",
  productId: "trout",
  weightGrams: 100,
  quantity: 1,
  name: "Форель",
  unitPriceMinor: 70000,
};
const set = {
  kind: "promo-sets" as const,
  productId: "winter",
  variantId: "promo-winter",
  name: "Зима",
  quantity: 2,
  unitPriceMinor: 200000,
  discountMinor: 10000,
  items: [{ ...jar, quantity: 3 }],
  version: JSON.stringify(["season", [[jar.variantId, 3, 100]], null, null]),
};
const sale: Sale = {
  status: "paid",
  paidAt: end - 1,
  totalMinor: 460000,
  lines: [jar, set],
  inventoryState: "consumed",
};
const pack: PackStock = {
  id: jar.variantId,
  product: jar.productId,
  name: jar.name,
  weight: 100,
  stock: { quantity: 14, reserved: 2, batches: [] },
  paused: false,
};

test("sales use two closed Kyiv weeks, zero bases and discounted line amounts", () => {
  const rows = [
    sale,
    { ...sale, paidAt: window.days[16]!.from },
    { ...sale, paidAt: window.days[23]!.from, orderStatus: "dispute" },
    { ...sale, paidAt: end },
    { ...sale, status: "refunded" },
    { ...sale, demo: true },
    { ...sale, lines: [{ ...jar, productId: "checkout-test" }] },
  ];
  const r = compareSales(rows.filter(paidSale), window);
  assert.equal(r.now.count, 2);
  assert.equal(r.now.flags, 1);
  assert.equal(r.before.count, 1);
  assert.equal(r.now.share, 0.5);
  assert.equal(r.goods?.[0]?.now, 780000);
  assert.equal(compareSales([], window).before.mean, null);
  assert.deepEqual(difference(0, 900), { delta: 900, rate: null });
  assert.equal(difference(null, 900), null);
});

test("stock uses paid consumption once, reconciles mixed baskets and respects reservations and pauses", () => {
  const mixed = { ...sale, inventoryLines: [{ ...jar, quantity: 7 }] };
  const moves = stockMovements([
    mixed,
    { ...mixed, inventoryState: "released" },
    { ...mixed, inventoryState: "reserved" },
  ]);
  assert.deepEqual(moves, [
    { day: "2026-12-19", sku: jar.variantId, loose: 1, sets: 6 },
  ]);
  assert.equal(stockMovements([sale]), null);
  assert.equal(stockMovements([{ ...mixed, inventoryLines: [jar] }]), null);
  const input = { moves: moves!, packs: [pack], days };
  assert.equal(speedRows(input, 7)[0]?.cover, 12);
  assert.equal(speedRows(input, 14)[0]?.cover, 24);
  assert.equal(
    speedRows({ ...input, packs: [{ ...pack, paused: true }] }, 14)[0]?.cover,
    null,
  );
  assert.equal(
    speedRows({ ...input, moves: [] }, 30)[0]?.state,
    "Без продажів",
  );
});

test("campaign includes late payments once per order, other offers and loose jars do not inflate totals", () => {
  const campaign = {
    id: "season",
    startsOn: "2026-12-06",
    endsOn: "2026-12-18",
  };
  const row = {
    ...sale,
    createdAt: kyivDayStart(campaign.endsOn),
    lines: [
      jar,
      set,
      { ...set, productId: "other" },
      { ...set, version: set.version.replace("season", "previous") },
    ],
  };
  const report = campaignResults(
    campaign,
    today,
    [{ id: "empty", name: "Без продажів" }],
    [
      row,
      { ...row, createdAt: kyivDayStart("2026-12-19") },
      { ...row, status: "pending" },
    ],
  );
  assert.equal(report?.full.amount, 780000);
  assert.equal(report?.full.count, 1);
  assert.equal(report?.full.units, 4);
  assert.equal(report?.full.rows[0]?.units, 0);
  assert.equal(report?.recent?.start, "2026-12-12");
  assert.equal(
    campaignResults(
      campaign,
      today,
      [],
      [{ ...row, lines: [{ ...set, version: "{}" }] }],
    ),
    null,
  );
});

test("queue deduplicates profiles per pack and overall, keeps older requests and filters inactive promo versions", () => {
  const labels: DemandLabels = {
    promo: [],
    gifts: new Map(),
    campaign: null,
  };
  const req = {
    targetId: "trout",
    variantId: jar.variantId,
    customerId: "private-id",
    createdAt: end - 1,
  };
  const data = demandSummary(
    [
      req,
      { ...req, createdAt: kyivDayStart("2026-10-05") },
      { ...req, variantId: undefined },
      { ...req, customerId: undefined },
      { ...req, targetId: "promo-sets/winter", promoVersion: set.version },
    ],
    labels,
    today,
    false,
  );
  assert.equal(data.profiles, 1);
  assert.equal(data.items.length, 2);
  assert.equal(data.items[0]?.age, 76);
  assert.equal(data.items[0]?.profiles, 1);
  assert.equal(data.excluded, 1);
  assert.equal(data.unknown, 1);
  assert.ok(!JSON.stringify(data).includes("private-id"));
  const recent = demandSummary(
    [req, req, { ...req, createdAt: window.days[23]!.from - 1 }],
    labels,
    today,
    true,
  );
  assert.equal(recent.items[0]?.now, 2);
  assert.equal(recent.items[0]?.before, 1);
  assert.equal(recent.items[0]?.month, 3);
});

test("actions check staff permissions before cache, share one 30-day query and cap all reads", async () => {
  let staff = false,
    admin = false;
  const reads: string[] = [];
  let overLimit = false;
  const query = (collection: string) => {
    let max = 0;
    return {
      where() {
        return this;
      },
      orderBy() {
        return this;
      },
      select(...fields: string[]) {
        assert.ok(!fields.some((k) => /contact|email|phone/i.test(k)));
        return this;
      },
      limit(n: number) {
        max = n;
        return this;
      },
      async get() {
        reads.push(collection + ":" + max);
        return { size: overLimit ? max : 0, docs: [] };
      },
    };
  };
  const actions = serverModule<
    typeof import("../../src/app/(staff)/admin/report-actions.ts")
  >("src/app/(staff)/admin/report-actions.ts", {
    "@/lib/server/staff-session": { getStaffSession: async () => staff },
    "@/lib/server/catalog/access": { catalogStaff: async () => admin },
    "../orders/storage": { orderCollection: () => query("orders") },
    "./orders/storage": { orderCollection: () => query("orders") },
    "../catalog/stale": { catalogTag: (s: string) => s },
    "../catalog/promo-campaign": { readManagedPromoCampaign: async () => null },
    "../firestore": { firebaseAdminDatabase: () => ({ collection: query }) },
    "next/cache": {
      unstable_cache: (fn: (...a: unknown[]) => Promise<unknown>) => {
        const cache = new Map<string, Promise<unknown>>();
        return (...args: unknown[]) => {
          const key = JSON.stringify(args);
          if (!cache.has(key)) cache.set(key, fn(...args));
          return cache.get(key);
        };
      },
    },
  });
  assert.deepEqual(await actions.loadSales(), { error: "session" });
  staff = true;
  for (const load of [
    actions.loadSpeed,
    actions.loadQueue,
    actions.loadRequests,
    actions.loadCampaign,
  ])
    assert.deepEqual(await load(), { error: "session" });
  assert.deepEqual(reads, []);
  assert.ok("data" in (await actions.loadSales()));
  admin = true;
  assert.ok("data" in (await actions.loadSpeed()));
  assert.ok("data" in (await actions.loadQueue()));
  assert.deepEqual(reads, [
    "orders:501",
    "catalog/main/caviar:51",
    "inquiries:501",
  ]);
  overLimit = true;
  assert.deepEqual(await actions.loadRequests(), { error: "limit" });
  await actions.loadRequests();
  assert.equal(reads.length, 4);
  assert.deepEqual(await actions.loadCampaign(), { error: "campaign" });
});

test(
  "report readers project Firestore records, exclude test inquiries and keep profile keys private",
  { skip: !process.env.FIRESTORE_EMULATOR_HOST },
  async (t) => {
    const host = process.env.FIRESTORE_EMULATOR_HOST!;
    assert.match(host, /^127\.0\.0\.1:\d+$/);
    const { Firestore } = await import("@google-cloud/firestore");
    const db = new Firestore({
      host,
      ssl: false,
      projectId: "demo-metrics-" + crypto.randomUUID().slice(0, 8),
    });
    t.after(() => db.terminate());
    const base = closedCalendarWindow(30),
      paidAt = base.to - 1;
    const req = {
      kind: "notify",
      status: "new",
      createdAt: paidAt,
      targetId: "trout",
      variantId: jar.variantId,
      customerId: "fixture-private",
    };
    const promo = {
      id: "season",
      published: true,
      startsOn: base.days[1]!.firstDay,
      endsOn: base.days.at(-1)!.firstDay,
    };
    await Promise.all([
      db.doc("orderBooks/development/orders/one").set({
        createdAt: paidAt,
        payment: { paidAt, status: "paid" },
        lines: sale.lines,
        totalMinor: sale.totalMinor,
        inventoryState: "consumed",
        inventoryLines: [{ ...jar, quantity: 7 }],
      }),
      db.doc("catalog/main/caviar/trout").set({
        published: true,
        data: {
          copy: {
            ua: {
              name: jar.name,
              variants: [
                { id: jar.variantId, weightGrams: 100, available: true },
              ],
            },
          },
          stock: { [jar.variantId]: pack.stock },
        },
      }),
      ...(
        [
          ["previous", { archived: true, everPublished: true }],
          ["legacy", { everPublished: true }],
          ["draft", { everPublished: false }],
          ["other", { archived: true, everPublished: true }],
        ] as const
      ).map(([id, flags]) =>
        db.doc("catalog/main/promoSets/" + id).set({
          published: false,
          ...flags,
          rank: 2,
          data: {
            name: { ua: "Попередній" },
            campaignId: id === "other" ? "other" : promo.id,
          },
        }),
      ),
      db.doc("catalog/main/promoSets/winter").set({
        published: true,
        rank: 1,
        data: {
          name: { ua: "Зима" },
          campaignId: promo.id,
          items: [{ variantId: jar.variantId, quantity: 3 }],
        },
      }),
      db.doc("inquiries/first").set(req),
      db.doc("inquiries/another").set(req),
      db.doc("inquiries/notNew").set({ ...req, status: "cancelled" }),
      db.doc("inquiries/internal").set({ ...req, test: true }),
      db.doc("inquiries/unrelated").set({ ...req, kind: "contact" }),
    ]);
    const actions = serverModule<
      typeof import("../../src/app/(staff)/admin/report-actions.ts")
    >("src/app/(staff)/admin/report-actions.ts", {
      "@/lib/server/staff-session": { getStaffSession: async () => true },
      "@/lib/server/catalog/access": { catalogStaff: async () => true },
      "../catalog/stale": { catalogTag: (s: string) => s },
      "../catalog/promo-campaign": {
        readManagedPromoCampaign: async () => promo,
      },
      "../firestore": { firebaseAdminDatabase: () => db },
      "next/cache": { unstable_cache: (fn: unknown) => fn },
    });
    const queue = await actions.loadQueue(),
      requests = await actions.loadRequests(),
      stock = await actions.loadSpeed(),
      campaign = await actions.loadCampaign(),
      sales = await actions.loadSales();
    assert.ok(
      "data" in queue &&
        "data" in requests &&
        "data" in stock &&
        "data" in sales &&
        "data" in campaign,
    );
    assert.equal(queue.data.items[0]?.name, "Форель · 100 г");
    assert.equal(queue.data.profiles, 1);
    assert.ok(!JSON.stringify(queue).includes(req.customerId));
    assert.equal(requests.data.items[0]?.now, 3);
    assert.equal(stock.data.packs[0]?.stock.reserved, 2);
    assert.equal(stock.data.moves[0]?.sets, 6);
    assert.equal(campaign.data.full.amount, 390000);
    assert.deepEqual(campaign.data.full.rows.map((r) => r.id).sort(), [
      "legacy",
      "previous",
      "winter",
    ]);
    assert.deepEqual(
      campaign.data.recent?.rows
        .filter((r) => r.archived)
        .map((r) => r.id)
        .sort(),
      ["legacy", "previous"],
    );
    assert.equal(
      campaign.data.full.rows.find((r) => r.id === "previous")?.units,
      0,
    );
    assert.equal(sales.data.now.total, 460000);
  },
);

test("campaign counts legacy and multi-extra orders under the same offer and rejects invalid extras", () => {
  const campaign = { id: "season", startsOn: "2026-12-06", endsOn: today };
  const report = (extras: unknown[]) =>
    campaignResults(
      campaign,
      today,
      [{ id: set.productId, name: "Оновлений" }],
      [
        set.version,
        JSON.stringify(["season", [[jar.variantId, 3, 100]], ...extras]),
      ].map((version) => ({
        ...sale,
        createdAt: end - 1,
        lines: [{ ...set, version }],
      })),
    );
  const pair = ["Листівка", "Card"];
  for (const extras of [
    [pair, pair],
    [pair, pair, pair],
  ]) {
    const result = report(extras);
    assert.equal(result?.full.count, 2);
    assert.equal(result?.full.rows[0]?.versions, 2);
    assert.equal(result?.full.amount, 780000);
  }
  assert.equal(report([pair, null]), null);
  assert.equal(report([pair, pair, [""]]), null);
});

test("stock coverage ranks longest first beyond 30 days without mixing in missing estimates", () => {
  const packs = [43, 0, 142, 55].map((quantity, i) => ({
    ...pack,
    id: String(i),
    stock: { quantity, reserved: 0, batches: [] },
  }));
  const moves = packs.map((p) => ({
    sku: p.id,
    day: days.at(-1)!,
    loose: 7,
    sets: 0,
  }));
  assert.deepEqual(
    speedRows({ packs, moves, days }, 7).map((r) => r.cover),
    [142, 55, 43, null],
  );
});
