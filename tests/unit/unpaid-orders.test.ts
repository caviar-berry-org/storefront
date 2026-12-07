import assert from "node:assert/strict";
import test from "node:test";
import {
  awaitsUnpaidAlert,
  claimableUnpaidAlert,
  unpaidReason,
} from "../../src/domain/unpaid-orders.ts";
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
