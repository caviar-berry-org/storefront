import assert from "node:assert/strict";
import test from "node:test";
import { resolve } from "node:path";
import { serverModule } from "../helpers/server-module.ts";

const id = "00000000-0000-0000-0000-000000000001";
const gift = {
  kind: "gift",
  targetId: "premium",
  status: "processed",
  createdAt: 10,
};
const firestore = resolve("src/lib/server/firestore.ts");
const session = resolve("src/lib/server/staff-session.ts");
const actions = "src/app/(staff)/admin/inquiries/actions.ts";
type Actions =
  typeof import("../../src/app/(staff)/admin/inquiries/actions.ts");

test("only real gift inquiries with a positive amount can be completed", async () => {
  let record: Record<string, unknown> = gift;
  let staff = true;
  const db = {
    collection: () => ({ doc: () => ({}) }),
    runTransaction: (fn: (tx: unknown) => unknown) =>
      fn({
        get: async () => ({ id, data: () => record }),
        update: () => assert.fail("unexpected write"),
      }),
  };
  const { updateInquiry, queryInquiries } = serverModule<Actions>(actions, {
    [firestore]: { firebaseAdminDatabase: () => db },
    [session]: {
      getStaffSession: async () => (staff ? { uid: "staff" } : null),
    },
    "next/cache": {
      unstable_cache: (f: unknown) => f,
      revalidatePath: () => {},
      updateTag: () => assert.fail("unexpected invalidation"),
    },
  });
  for (const amount of [
    "",
    "0",
    "-1",
    "3,456",
    "65 00",
    "9999999,999",
    "1e3",
    "NaN",
    "1.5.0",
    null,
    [],
  ]) {
    assert.deepEqual(
      await updateInquiry(id, "completed", 0, amount as string),
      { error: "amount" },
    );
  }
  for (record of [
    { ...gift, targetId: "corp" },
    { ...gift, test: true },
    { kind: "write" },
    { kind: "notify" },
    { kind: "other" },
  ]) {
    assert.deepEqual(await updateInquiry(id, "completed", 0, "500"), {
      error: "invalid",
    });
  }
  assert.deepEqual(await queryInquiries("corporate", "", "completed", null), {
    error: "invalid",
  });
  staff = false;
  assert.deepEqual(await updateInquiry(id, "completed", 0, "500"), {
    error: "unavailable",
  });
});

test(
  "gift receipts join completed orders once, including corrections, races and withdrawal",
  { skip: !process.env.FIRESTORE_EMULATOR_HOST },
  async (t) => {
    const host = process.env.FIRESTORE_EMULATOR_HOST!;
    assert.match(host, /^127\.0\.0\.1:\d+$/);
    const { Firestore } = await import("@google-cloud/firestore");
    const db = new Firestore({
      host,
      ssl: false,
      projectId: "demo-gift-" + crypto.randomUUID().slice(0, 8),
    });
    t.after(() => db.terminate());
    const tags: string[] = [];
    const mocks = {
      [firestore]: { firebaseAdminDatabase: () => db },
      [session]: {
        getStaffSession: async () => ({ uid: "staff", role: "manager" }),
      },
      "next/cache": {
        unstable_cache: (f: unknown) => f,
        revalidatePath: () => {},
        updateTag: (tag: string) => tags.push(tag),
      },
    };
    const { updateInquiry, queryInquiries } = serverModule<Actions>(
      actions,
      mocks,
    );
    const { readDashboardMetrics, completedOrdersTag } = serverModule<
      typeof import("../../src/lib/server/dashboard-metrics.ts")
    >("src/lib/server/dashboard-metrics.ts", mocks);
    async function expectTotals(count: number, total: number, discount = 0) {
      const report = await readDashboardMetrics(false);
      assert.equal(report.orders?.count, count);
      assert.equal(report.orders?.total, total);
      assert.equal(report.discounts?.discount, discount);
    }
    const ref = db.doc("inquiries/" + id);
    await ref.set(gift);
    await expectTotals(0, 0);
    await updateInquiry(id, "completed", 0, "6 500,05");
    await expectTotals(1, 650005);
    const page = await queryInquiries("gifts", "", "completed", null);
    assert.ok("rows" in page);
    assert.equal(page.rows[0]?.completedGiftTotalMinor, 650005);
    const orders = db.collection("orderBooks/development/orders");
    await orders.add({
      status: "received",
      totalMinor: 1000000,
      discountMinor: 100,
    });
    await orders.add({ status: "shipped", totalMinor: 80000 });
    await expectTotals(2, 1650005, 100);
    await updateInquiry(id, "completed", 1, "6500.05");
    assert.equal(tags.length, 1);
    const edits = await Promise.all(
      ["6800", "7500"].map((value) => updateInquiry(id, "completed", 1, value)),
    );
    assert.equal(
      edits.filter((e) => "error" in e && e.error === "conflict").length,
      1,
    );
    const total = "error" in edits[0]! ? 750000 : 680000;
    await expectTotals(2, 1000000 + total, 100);
    await updateInquiry(id, "processed", 2);
    await expectTotals(1, 1000000, 100);
    assert.equal((await ref.get()).get("completedGiftTotalMinor"), undefined);
    assert.deepEqual(tags, [
      completedOrdersTag,
      completedOrdersTag,
      completedOrdersTag,
    ]);
    const events = (await ref.collection("activity").get()).docs.map((doc) =>
      doc.data(),
    );
    assert.equal(events.length, 3);
    assert.ok(
      events.some(
        (e) =>
          e.beforeMinor === 650005 &&
          e.afterMinor === total &&
          e.actor === "staff",
      ),
    );
    assert.equal((await orders.get()).size, 2);
  },
);

test("an unavailable gift aggregate never leaves partial dashboard totals", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  const { readDashboardMetrics } = serverModule<
    typeof import("../../src/lib/server/dashboard-metrics.ts")
  >("src/lib/server/dashboard-metrics.ts", {
    "next/cache": { unstable_cache: (f: unknown) => f },
    "./orders/storage": {
      orderCollection: () => ({
        where() {
          return this;
        },
        aggregate: () => ({
          get: async () => ({
            data: () => ({ count: 1, total: 350000, discount: 2000 }),
          }),
        }),
      }),
    },
    [firestore]: {
      firebaseAdminDatabase: () => ({
        collection: () => {
          throw new Error("offline");
        },
      }),
    },
  });
  const result = await readDashboardMetrics(false);
  assert.equal(result.orders, null);
  assert.equal(result.discounts?.discount, 2000);
  assert.equal(log.mock.callCount(), 1);
});
