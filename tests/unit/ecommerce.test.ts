import assert from "node:assert/strict";
import test from "node:test";
import {
  ecommerceValue,
  purchaseEcommerce,
} from "../../src/domain/ecommerce.ts";
import type { Order } from "../../src/domain/orders.ts";

test("purchase splits a fractional unit discount under the same Merchant SKU", () => {
  const order = {
    number: "CB-TEST",
    totalMinor: 374,
    subtotalMinor: 300,
    discountMinor: 1,
    shippingMinor: 75,
    lines: [
      {
        productId: "sterlet",
        variantId: "sterlet-50",
        name: "Sterlet",
        weightGrams: 50,
        quantity: 3,
        unitPriceMinor: 100,
        discountMinor: 1,
      },
    ],
  } as Order;
  const payload = purchaseEcommerce(order)!;
  assert.equal(payload.transaction_id, "CB-TEST");
  assert.equal(payload.currency, "UAH");
  assert.equal(payload.value, 2.99);
  assert.equal(payload.shipping, 0.75);
  assert.equal(ecommerceValue(payload.items), payload.value);
  assert.deepEqual(
    payload.items.map(({ item_id, price, quantity }) => [
      item_id,
      price,
      quantity,
    ]),
    [
      ["sterlet-50", 0.99, 1],
      ["sterlet-50", 1, 2],
    ],
  );
  assert.equal(purchaseEcommerce({ ...order, discountMinor: 2 }), null);
  assert.equal(
    purchaseEcommerce({
      ...order,
      lines: [
        ...order.lines,
        { ...order.lines[0]!, productId: "checkout-test" },
      ],
    }),
    null,
  );
});
