import assert from "node:assert/strict";
import test from "node:test";
import {
  awaitsUnpaidAlert,
  claimableUnpaidAlert,
  unpaidReason,
} from "../../src/domain/unpaid-orders.ts";
import {
  findRetry,
  type RetryCandidate,
} from "../../src/domain/order-retry.ts";
import type { Order } from "../../src/domain/orders.ts";

const hour = 3_600_000;
const now = Date.parse("2026-12-07T12:00:00Z");
const order = (overrides: Partial<Order> = {}): Order =>
  ({
    id: "order",
    number: "CB-20261207-00000001",
    createdAt: now - 2 * hour,
    status: "processing",
    type: "online",
    customer: { name: null, email: null, phone: null, type: "retail" },
    payment: { method: "online", status: "failed" },
    ...overrides,
  }) as Order;

test("an unpaid card order is a lead after an hour and history after a day", () => {
  assert.equal(awaitsUnpaidAlert(order(), now), true);
  assert.equal(
    awaitsUnpaidAlert(order({ createdAt: now - 59 * 60_000 }), now),
    false,
  );
  assert.equal(
    awaitsUnpaidAlert(order({ createdAt: now - 25 * hour }), now),
    false,
  );
  assert.equal(awaitsUnpaidAlert(order({ status: "cancelled" }), now), false);
  assert.equal(awaitsUnpaidAlert(order({ demo: true }), now), false);
  for (const status of ["pending", "paid", "refunded"] as const)
    assert.equal(
      awaitsUnpaidAlert(order({ payment: { method: "online", status } }), now),
      false,
      status,
    );
  assert.equal(
    awaitsUnpaidAlert(
      order({ payment: { method: "iban", status: "failed" } }),
      now,
    ),
    false,
  );
});

test("one alert per order: sent stays sent, a failed send retries three times", () => {
  assert.equal(claimableUnpaidAlert(undefined, now), true);
  assert.equal(
    claimableUnpaidAlert({ state: "sent", attempts: 1, at: now }, now),
    false,
  );
  assert.equal(
    claimableUnpaidAlert({ state: "failed", attempts: 1, at: now }, now),
    true,
  );
  assert.equal(
    claimableUnpaidAlert({ state: "failed", attempts: 3, at: now }, now),
    false,
  );
  assert.equal(
    claimableUnpaidAlert(
      { state: "sending", attempts: 1, at: now - 60_000 },
      now,
    ),
    false,
  );
  assert.equal(
    claimableUnpaidAlert(
      { state: "sending", attempts: 1, at: now - hour },
      now,
    ),
    true,
  );
});

test("mono's outcome is read as a reason a person can act on", () => {
  assert.equal(unpaidReason("expired", undefined), "abandoned");
  assert.equal(unpaidReason("failure", "59"), "funds");
  assert.equal(unpaidReason("failure", "1045"), "secure");
  assert.equal(unpaidReason("failure", "8002"), "buyerCancelled");
  assert.equal(unpaidReason("failure", "1406"), "blocked");
  assert.equal(unpaidReason("failure", "8003"), "technical");
  assert.equal(unpaidReason("failure", "54"), "technical");
  assert.equal(unpaidReason("failure", "424242"), "declined");
  assert.equal(unpaidReason("failure", undefined), "declined");
});

test("a retry requires matching contacts, total and basket within one day and prioritizes paid orders", () => {
  const failed = order({
    customer: {
      name: "Test Buyer",
      phone: "+380991234567",
      email: "test@example.org",
      type: "retail",
    },
    totalMinor: 300,
    lines: ["a", "b"].map((variantId) => ({
      variantId,
      productId: "trout",
      quantity: 1,
      unitPriceMinor: 150,
      weightGrams: 100,
    })) as Order["lines"],
  });
  const paid: RetryCandidate = {
    ...failed,
    id: "next",
    number: "CB-2",
    createdAt: now,
    lines: [...failed.lines].reverse(),
    customer: {
      ...failed.customer,
      name: "test  buyer",
      email: "TEST@example.org",
      phone: "0991234567",
    },
    payment: { status: "paid" },
  };
  const transfer: RetryCandidate = {
    ...paid,
    type: "iban",
    id: "transfer",
    payment: { status: "pending" },
    createdAt: now - 1000,
  };
  assert.deepEqual(findRetry(failed, [transfer]), {
    id: "transfer",
    number: "CB-2",
    type: "iban",
    paid: false,
  });
  assert.equal(findRetry(failed, [transfer, paid])?.id, "next");
  for (const change of [
    { customer: { ...paid.customer, name: "Other" } },
    { customer: { ...paid.customer, email: "other@example.org" } },
    { customer: { ...paid.customer, phone: "0991234568" } },
    { lines: paid.lines.slice(1) },
    { lines: paid.lines.map((l) => ({ ...l, quantity: 2 })) },
    { totalMinor: 400 },
    { createdAt: failed.createdAt },
    { createdAt: failed.createdAt + 24 * hour + 1 },
    { status: "cancelled" },
    { status: "dispute" },
    { demo: true },
    { payment: { status: "refunded" } },
    { payment: { status: "pending" } },
  ] satisfies Partial<RetryCandidate>[])
    assert.equal(findRetry(failed, [{ ...paid, ...change }]), undefined);
  assert.equal(
    findRetry({ ...failed, status: "cancelled" }, [paid]),
    undefined,
  );
});
