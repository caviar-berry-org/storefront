import assert from "node:assert/strict";
import { test } from "node:test";
import { resolve } from "node:path";
import { serverModule } from "../helpers/server-module.ts";
import type { CustomerActivity } from "../../src/domain/customer-directory.ts";
import { orderStatuses } from "../../src/domain/orders.ts";

const customerId = "customer";
const inquiryId = "11111111-1111-1111-1111-111111111111";
const inquiry = {
  kind: "notify",
  customerId,
  targetId: "trout",
  variantId: "trout-100",
};
const order = { "customer.id": customerId, status: "received" };
const restock: CustomerActivity = {
  id: inquiryId,
  kind: "restock",
  subject: "Notify me",
  occurredAt: 123,
};
const purchase: CustomerActivity = {
  id: "sale",
  kind: "order",
  orderId: "sale",
  subject: "Order",
  occurredAt: 100,
};

function fixture(events: CustomerActivity[]) {
  const calls: string[][] = [];
  const data = new Map<string, Record<string, unknown>>([
    ["inquiries/" + inquiryId, inquiry],
    ["orderBooks/development/orders/sale", order],
  ]);
  const query = {
    orderBy: () => query,
    startAfter: () => query,
    limit: (n: number) => ({
      get: async () => ({
        size: Math.min(n, events.length),
        docs: events
          .slice(0, n)
          .map(({ id, ...row }) => ({ id, data: () => row })),
      }),
    }),
  };
  const db = {
    collection: (path: string) => ({
      doc: (id: string) => ({
        path: path + "/" + id,
        firestore: db,
        get: async () => ({
          id,
          exists: true,
          data: () => ({ name: "Sample" }),
        }),
        collection: () => query,
      }),
    }),
    getAll: async (...args: { path: string; fieldMask?: string[] }[]) => {
      const mask = args.pop()?.fieldMask;
      assert.deepEqual(mask?.slice().sort(), [
        "customer.id",
        "customerId",
        "kind",
        "status",
        "targetId",
        "variantId",
      ]);
      calls.push(args.map((ref) => ref.path));
      return args.reverse().map((ref) => ({
        ref,
        exists: data.has(ref.path),
        get: (key: string) => data.get(ref.path)?.[key],
      }));
    },
  };
  const directory = serverModule<
    typeof import("../../src/lib/server/customer-directory.ts")
  >("src/lib/server/customer-directory.ts", {
    [resolve("src/lib/server/firestore.ts")]: {
      firebaseAdminDatabase: () => db,
    },
    "./observability": { errorLabel: () => "test" },
  });
  return {
    data,
    calls,
    read: async () => {
      const detail = await directory.readCustomerDetail(customerId);
      assert.ok(detail);
      return detail;
    },
    fail: () => {
      db.getAll = async () => {
        throw new Error("offline");
      };
    },
  };
}

test("one masked batch reads only visible history, resolves the legacy pack and refreshes every order status", async () => {
  const f = fixture([
    restock,
    purchase,
    purchase,
    ...Array.from({ length: 7 }, (_, i) => ({
      ...restock,
      id: String(i),
      kind: "contact" as const,
    })),
    { ...purchase, id: "older", orderId: "older" },
  ]);
  for (const status of orderStatuses) {
    f.data.set("orderBooks/development/orders/sale", { ...order, status });
    const detail = await f.read();
    assert.equal(detail.historyUnavailable, false);
    assert.equal(detail.activity.length, 10);
    assert.equal(detail.activity[0]!.restockLabel, "Ікра форелі · 100 г");
    assert.equal(detail.activity[1]!.orderStatus, status);
    assert.equal(detail.activity[2]!.orderStatus, status);
    assert.ok(detail.older);
    assert.deepEqual(f.calls.at(-1), [
      "inquiries/" + inquiryId,
      "orderBooks/development/orders/sale",
    ]);
  }
  assert.equal(f.calls.length, orderStatuses.length);
});

test("snapshots, unrelated events and malformed references need no batch", async () => {
  const f = fixture([
    { ...restock, restockLabel: "Новий товар · 80 г" },
    { ...restock, id: "../bad" },
    { ...purchase, orderId: "bad/path" },
    { ...purchase, kind: "contact" },
  ]);
  const detail = await f.read();
  assert.equal(detail.activity[0]!.restockLabel, "Новий товар · 80 г");
  assert.deepEqual(f.calls, []);
});

test("legacy labels require matching owners and exact targets, with no guessed weight", async () => {
  const f = fixture([restock, purchase]);
  const label = async (row: Record<string, unknown>) => {
    f.data.set("inquiries/" + inquiryId, { ...inquiry, ...row });
    return (await f.read()).activity[0]!.restockLabel;
  };
  assert.equal(await label({ variantId: undefined }), "Ікра форелі");
  assert.equal(await label({ variantId: "other-100" }), undefined);
  assert.equal(
    await label({ targetId: "gifts/tasting", variantId: undefined }),
    "«Дегустація»",
  );
  assert.equal(await label({ targetId: "missing" }), undefined);
  assert.equal(await label({ customerId: "other" }), undefined);
  assert.equal(await label({ kind: "write" }), undefined);
  for (const row of [
    { ...order, status: "unknown" },
    { ...order, "customer.id": "other" },
  ]) {
    f.data.set("orderBooks/development/orders/sale", row);
    assert.equal((await f.read()).activity[1]!.orderStatus, undefined);
  }
  f.data.clear();
  const missing = await f.read();
  assert.equal(missing.activity[0]!.restockLabel, undefined);
  assert.equal(missing.activity[1]!.orderStatus, undefined);
  f.fail();
  const fallback = await f.read();
  assert.equal(fallback.historyUnavailable, true);
  assert.equal(fallback.activity[1]!.subject, purchase.subject);
});
