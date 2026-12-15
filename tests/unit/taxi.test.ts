import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { checkout, fixture } from "../helpers/promo-checkout.ts";
import { serverModule } from "../helpers/server-module.ts";
import { availableOrderStatuses, type Order } from "../../src/domain/orders.ts";

test("taxi validates manual fields without looking up the carrier and rejects mixed payloads", async () => {
  const f = fixture(),
    post = checkout(f),
    data = f.input([f.loose]);
  Object.assign(data.contact, {
    delivery: "taxi",
    address: "Київська 1",
    payment: "transfer",
  });
  delete process.env.TAXI_DELIVERY_ENABLED;
  const disabled = await post(data);
  assert.equal(disabled.status, 422);
  assert.ok((await disabled.json()).errors.delivery);
  process.env.TAXI_DELIVERY_ENABLED = "true";
  for (const [key, value] of [
    ["city", "  "],
    ["city", "a".repeat(121)],
    ["address", "ab"],
    ["address", "a".repeat(251)],
    ["address", "abc\n123"],
    ["taxiDetails", 123],
    ["taxiDetails", "x".repeat(121)],
  ] as const) {
    const response = await post({
      ...data,
      contact: { ...data.contact, [key]: value },
    });
    assert.equal(response.status, 422);
    assert.ok((await response.json()).errors[key]);
  }
  for (const fields of [
    { street: "street" },
    { cityRef: "fake" },
    { house: "1" },
    { branchRef: "1" },
    { shippingMinor: 100 },
    { delivery: "branch" as const, taxiDetails: "2" },
  ]) {
    assert.equal(
      (await post({ ...data, contact: { ...data.contact, ...fields } })).status,
      400,
    );
  }
  assert.deepEqual(f.delivery, []);
  assert.equal(f.jobs().length, 0);
  assert.equal(f.alerts.length, 0);
  assert.equal(f.stock().quantity, 100);
  delete process.env.TAXI_DELIVERY_ENABLED;
});
test("taxi survives campaign closure, replay and rollback without waybills or a second alert", async () => {
  const f = fixture(),
    post = checkout(f),
    data = f.input([f.loose]),
    key = randomUUID();
  process.env.TAXI_DELIVERY_ENABLED = "true";
  process.env.PROMO_SETS_ENABLED = "false";
  Object.assign(data.contact, {
    delivery: "taxi",
    address: "Test 1",
    payment: "transfer",
  });
  const first = await post(data, key);
  assert.equal(first.status, 201);
  const { orderId } = await first.json();
  delete process.env.TAXI_DELIVERY_ENABLED;
  const retry = await post(data, key);
  assert.equal(retry.status, 201);
  assert.equal((await retry.json()).orderId, orderId);
  assert.equal(f.alerts.length, 1);
  assert.equal(f.jobs().length, 2);
  assert.equal(f.stock().quantity, 99);
  assert.deepEqual(f.delivery, []);
  const order = f.rows.get(
    "orderBooks/development/orders/" + orderId,
  ) as unknown as Order;
  assert.deepEqual(availableOrderStatuses({ ...order, status: "shipped" }), [
    "received",
  ]);
  let lookups = 0;
  const { saveTracking } = serverModule<
    typeof import("../../src/lib/server/orders/tracking.ts")
  >("src/lib/server/orders/tracking.ts", {
    ...f.mocks,
    [resolve("src/lib/server/delivery/nova-poshta.ts")]: {
      verifyTracking: () => {
        lookups++;
      },
    },
  });
  for (const code of ["20450000000001", ""])
    assert.deepEqual(
      await saveTracking(order.id, code, order.revision, { uid: "test" }, true),
      { error: "invalid" },
    );
  assert.equal(lookups, 0);
  assert.equal(f.jobs().length, 2);
});
