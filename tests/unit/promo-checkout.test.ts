import assert from "node:assert/strict";
import test from "node:test";
import { resolve } from "node:path";
import { randomUUID, createSign, generateKeyPairSync } from "node:crypto";
import {
  fixture,
  checkout,
  event,
  jars,
  sets,
} from "../helpers/promo-checkout.ts";
import { serverModule } from "../helpers/server-module.ts";
import type { initialCaviar } from "../../src/lib/catalog-fixtures.ts";
import { catalogSupport } from "../../src/lib/catalog-collections.ts";
import { invoiceBasket } from "../../src/domain/payment.ts";
import { promotionCampaign } from "../../src/domain/promotion.ts";
import type { Order } from "../../src/domain/orders.ts";
import {
  orderMessage,
  ownerOrderFields,
} from "../../src/lib/server/mail/templates.ts";
import { purchaseEcommerce } from "../../src/domain/ecommerce.ts";
import {
  closedCalendarWindow,
  summarizePayments,
} from "../../src/domain/payment-report.ts";

const last = Date.parse("2027-01-14T21:59:59Z");
const codes = "promotionBooks/development/codes/TEST";
test("the set and loose jars share one reservation and one payment", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: last });
  const f = fixture();
  const order = await f.payment.ensureInvoice(await f.create());
  assert.equal(order.lines.length, 3);
  for (const line of order.lines.filter((line) => line.kind === "promo-sets"))
    assert.equal(
      f.rows.get(
        `${catalogSupport.historicalReferences}/promo-sets-${line.productId}`,
      )?.orders,
      true,
    );
  assert.equal(f.stock().reserved, 3);
  assert.equal(f.stock("trout-200").reserved, 3);
  assert.deepEqual(f.jobs(), []);
  const paid = await f.payment.applyPayment(event(order), "webhook");
  assert.equal(paid.inventoryState, "consumed");
  assert.equal(f.stock().quantity, 97);
  assert.equal(f.stock().reserved, 0);
  assert.equal(f.jobs().length, 2);
  assert.equal(f.alerts.length, 1);
});
test("checkout route: three baskets × three delivery methods × three payments in both languages", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: last });
  const f = fixture(),
    post = checkout(f);
  const seed = structuredClone(f.rows);
  process.env.TAXI_DELIVERY_ENABLED = "true";
  let cases = 0;
  for (const locale of ["ua", "en"] as const)
    for (const items of [
      [f.loose],
      [f.set("big-boss", 2)],
      [f.set("big-boss"), f.set("christmas"), f.loose],
    ])
      for (const delivery of ["branch", "courier", "taxi"] as const)
        for (const payment of ["online", "transfer", "invoice"] as const) {
          f.rows.clear();
          for (const [key, row] of structuredClone(seed)) f.rows.set(key, row);
          f.delivery.length = f.alerts.length = 0;
          const data = f.input(items);
          data.locale = locale;
          Object.assign(data.contact, {
            delivery,
            payment,
            address: "Test 1",
            ...(delivery === "courier" && { street: "Test", house: "1" }),
            ...(delivery === "taxi" && {
              city: "  Біла   Церква  ",
              taxiDetails: " кв.   7 ",
              comment: "Без дзвінка у двері",
            }),
          });
          const response = await post(data);
          const body = await response.json();
          assert.equal(response.status, 201, JSON.stringify(body));
          let order = f.rows.get(
            "orderBooks/development/orders/" + body.orderId,
          ) as unknown as Order;
          assert.deepEqual(
            f.delivery,
            delivery === "taxi" ? [] : [delivery, delivery + "-tx"],
          );
          assert.equal(order.payment.status, "pending");
          assert.equal(
            order.type,
            payment === "transfer"
              ? "iban"
              : payment === "invoice"
                ? "corporate"
                : "online",
          );
          assert.equal(order.delivery?.method, delivery);
          assert.equal(order.lines.length, items.length);
          const activity = f.rows.get(
            "customers/" + order.customer.id + "/activity/" + order.id,
          );
          assert.equal(activity?.orderId, order.id);
          assert.equal(activity?.totalMinor, order.totalMinor);
          assert.equal(order.totalMinor, data.expectedTotalMinor);
          assert.equal(order.locale, locale);
          assert.equal(f.jobs().length, payment === "online" ? 0 : 2);
          assert.equal(f.alerts.length, payment === "online" ? 0 : 1);
          if (payment === "online") {
            assert.equal(order.inventoryState, "reserved");
            order = await f.payment.applyPayment(event(order), "webhook");
            await f.payment.applyPayment(event(order), "webhook");
          }
          assert.equal(order.inventoryState, "consumed");
          assert.equal(f.jobs().length, 2);
          assert.equal(f.alerts.length, 1);
          assert.equal(f.alerts[0]![0], "order");
          assert.equal(
            f.stock().quantity,
            100 - items.reduce((n, l) => n + l.quantity, 0),
          );
          const basket = invoiceBasket(order.lines);
          assert.equal(
            basket.reduce((n, l) => n + l.total, 0),
            order.totalMinor,
          );
          const message = orderMessage(
            order,
            payment === "online" ? "paid" : "created",
          );
          assert.doesNotMatch(
            JSON.stringify([basket, message.text, message.html, f.alerts]),
            /undefined [гg]/,
          );
          if (delivery === "taxi") {
            assert.deepEqual(order.delivery, {
              method: "taxi",
              city: "Біла Церква",
              destination: "Test 1, кв. 7",
              comment: "Без дзвінка у двері",
            });
            assert.equal((f.alerts[0]![3] as { taxi: boolean }).taxi, true);
            assert.equal(
              Object.values(f.alerts[0]![2] as object)[0],
              "Без дзвінка у двері",
            );
            const staffDelivery = ownerOrderFields(order).delivery;
            assert.match(staffDelivery!, /Адреса доставки: Test 1, кв\. 7/);
            assert.doesNotMatch(staffDelivery!, /відділення/iu);
            for (const body of [message.text, message.html]) {
              assert.match(
                body,
                locale === "ua" ? /Таксі по Києву/ : /Taxi in Kyiv/,
              );
              assert.match(body, locale === "ua" ? /водієві/ : /driver/);
              assert.doesNotMatch(body, /Nova Poshta|Нов[аої]+ пошт/iu);
            }
          }
          assert.equal(purchaseEcommerce(order)?.value, order.totalMinor / 100);
          if (data.items[0]!.version) {
            const line = order.lines[0]!;
            assert.ok(line.kind === "promo-sets");
            assert.equal(line.weightGrams, undefined);
            assert.equal(line.items.length, 4);
            assert.ok(line.gift);
            assert.ok(
              message.text.includes("BIG BOSS") &&
                message.html.includes("BIG BOSS"),
            );
            assert.ok(JSON.stringify(f.alerts).includes("BIG BOSS"));
            assert.equal(basket[0]!.name, line.name);
            assert.equal(
              purchaseEcommerce(order)?.items[0]?.item_variant,
              "set",
            );
            const report = summarizePayments(
              [
                {
                  lines: order.lines,
                  totalMinor: order.totalMinor,
                  status: "paid",
                  paidAt: last,
                },
              ],
              closedCalendarWindow(7, last + 86400000),
            ).periods[7];
            assert.equal(report.totalMinor, order.totalMinor);
            assert.equal(
              report.packs.find((p) => p.sku === line.variantId)?.units,
              line.quantity,
            );
            assert.equal(report.packs.length, items.length);
          } else assert.equal(order.inventoryLines, undefined);
          cases++;
        }
  assert.equal(cases, 54);
  delete process.env.TAXI_DELIVERY_ENABLED;
});

test("midnight closes new sales but not retries and the issued invoice", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: last });
  const f = fixture(),
    key = randomUUID(),
    data = f.input();
  const order = await f.payment.ensureInvoice(await f.create(data, key));
  assert.equal(order.expiresAt, last + 1200000);
  f.rowsBySet[0]!.data.items = [];
  t.mock.timers.tick(2000);
  const carrierChecks = f.delivery.length;
  await assert.rejects(f.create(data), /STOCK/);
  assert.equal(f.delivery.length, carrierChecks);
  process.env.PROMO_SETS_ENABLED = "false";
  assert.equal((await f.create(data, key)).id, order.id);
  await assert.rejects(
    f.create({ ...data, expectedTotalMinor: 1 }, key),
    /CONFLICT/,
  );
  const paid = await f.payment.applyPayment(
    event(order, "success", 2000),
    "scheduled",
  );
  assert.deepEqual(paid.lines, order.lines);
  assert.equal(f.stock().quantity, 97);
  assert.deepEqual(
    paid.inventoryLines
      ?.find((i) => i.variantId === "sterlet-50")
      ?.batches?.map((b) => b.quantity),
    [1, 2],
  );
  assert.equal(f.jobs().length, 2);
});

test("a retried transaction checks Kyiv time again", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: last });
  const f = fixture();
  const run = f.db.runTransaction;
  f.db.runTransaction = async (callback) => {
    await assert.rejects(
      run(async (tx) => {
        await callback(tx);
        throw new Error("retry");
      }),
      /retry/,
    );
    t.mock.timers.tick(1000);
    return run(callback);
  };
  await assert.rejects(f.create(), /STOCK/);
  assert.equal(f.stock().reserved, 0);
  assert.equal(f.jobs().length, 0);
});

test("expiry releases the shared stock and a late charge is disputed exactly once", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: last });
  const f = fixture();
  const order = await f.payment.ensureInvoice(await f.create());
  t.mock.timers.tick(1201000);
  const failed = await f.payment.applyPayment(
    event(order, "expired", 1200000),
    "scheduled",
  );
  assert.equal(failed.inventoryState, "released");
  assert.equal(f.stock().reserved, 0);
  assert.equal(f.jobs().length, 0);
  const late = event(order, "success", 1201000);
  assert.equal(
    (await f.payment.applyPayment(late, "webhook")).status,
    "dispute",
  );
  await f.payment.applyPayment(late, "webhook");
  assert.equal(f.stock().quantity, 100);
  assert.equal(f.jobs().length, 2);
  assert.deepEqual(f.alerts.map((a) => a[0]).sort(), ["error", "order"]);
});

test("cancel restores actual batches for unpaid transfers, releases invoices and leaves paid stock for staff", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: last });
  for (const state of ["transfer", "pending", "paid"]) {
    const f = fixture();
    const { cancelOrder } = serverModule<
      typeof import("../../src/lib/server/orders/cancel.ts")
    >("src/lib/server/orders/cancel.ts", f.mocks);
    const data = f.input();
    if (state === "transfer") data.contact.payment = "transfer";
    let order = await f.payment.ensureInvoice(await f.create(data));
    if (state === "paid")
      order = await f.payment.applyPayment(event(order), "webhook");
    else f.invalidate(event(order, "expired"));
    f.rows.delete(sets + "/christmas");
    process.env.PROMO_SETS_ENABLED = "false";
    f.rows.get("orderBooks/development/orders/" + order.id)!.status = "viewed";
    const result = await cancelOrder(order.id, order.revision, { uid: "test" });
    assert.ok("changed" in result && result.changed);
    assert.equal(f.stock().reserved, 0);
    assert.equal(f.stock().quantity, state === "paid" ? 97 : 100);
    assert.deepEqual(
      f
        .stock()
        .batches.map((b) => b.quantity)
        .sort((a, b) => a - b),
      state === "paid" ? [97] : [1, 99],
    );
    assert.equal(f.jobs().length, state === "pending" ? 0 : 2);
  }
});

test("legacy promo only applies to loose eligible jars, including rounding", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: last });
  for (const payment of ["transfer", "online"] as const) {
    const f = fixture();
    f.rows.set(codes, {
      campaign: promotionCampaign,
      percent: 7,
      expiresAt: last + 100000,
    });
    const only = f.input([f.set("big-boss")]);
    only.contact.payment = payment;
    assert.equal(
      (await f.create({ ...only, promoCode: "TEST" })).promotion,
      undefined,
    );
    assert.equal(f.rows.get(codes)?.reservedBy, undefined);
    assert.equal(f.rows.get(codes)?.consumedBy, undefined);
    const data = f.input([
      f.set("christmas"),
      { ...f.loose, quantity: 3 },
      { variantId: "trout-200", quantity: 1 },
    ]);
    const product = f.rows.get(jars + "/sterlet")!.data as ReturnType<
      typeof initialCaviar
    >[number]["data"];
    const pack = product.copy.ua.variants.find((v) => v.id === "sterlet-50")!;
    pack.priceMinor += 5;
    data.expectedSubtotalMinor += 15;
    data.expectedTotalMinor =
      data.expectedSubtotalMinor - Math.round(pack.priceMinor * 3 * 0.07);
    data.contact.payment = payment;
    const order = await f.create({ ...data, promoCode: "TEST" });
    assert.equal(
      f.rows.get(codes)?.[payment === "online" ? "reservedBy" : "consumedBy"],
      order.id,
    );
    assert.deepEqual(
      order.lines.map((l) => l.discountMinor),
      [undefined, order.discountMinor, undefined],
    );
    const basket = invoiceBasket(order.lines);
    assert.equal(basket.length, 4);
    assert.equal(
      basket.reduce((n, l) => n + l.total, 0),
      order.totalMinor,
    );
    if (payment === "online") {
      await f.payment.applyPayment(
        event(await f.payment.ensureInvoice(order)),
        "webhook",
      );
      assert.equal(f.rows.get(codes)?.consumedBy, order.id);
    }
  }
});

test("tampering, disabled campaigns, thresholds and rollback", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: last });
  const f = fixture(),
    data = f.input(),
    post = checkout(f);
  for (const change of [
    { version: "old" },
    { priceMinor: 1 },
    { quantity: 100 },
    { quantity: 0 },
    { items: [] },
    { variantId: "promo-" },
  ]) {
    const bad = structuredClone(data);
    Object.assign(bad.items[0]!, change);
    await assert.rejects(f.create(bad), /STOCK/);
  }
  const hidden = f.rowsBySet[0]!;
  hidden.published = false;
  const response = await post(data);
  assert.equal(response.status, 409);
  const body = await response.json();
  assert.ok(body.changed.includes("promo-christmas"));
  assert.ok(body.missingSets.includes("promo-christmas"));
  hidden.published = true;
  hidden.data.items.reverse();
  await assert.rejects(f.create(data), /STOCK/);
  hidden.data.items.reverse();
  process.env.PROMO_SETS_ENABLED = "false";
  await assert.rejects(f.create(data), /STOCK/);
  process.env.PROMO_SETS_ENABLED = "true";
  const stock = f.stock();
  stock.reserved = 98;
  await assert.rejects(f.create(data), /STOCK/);
  stock.reserved = 97;
  await assert.rejects(f.create({ ...data, expectedTotalMinor: 1 }), /STOCK/);
  const before = structuredClone(f.rows);
  f.unavailable();
  await assert.rejects(f.create(), /Storage unavailable/);
  assert.deepEqual(f.rows, before);
});

test("100000 UAH before discounts and 6 BIG BOSS plus Premium", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: last });
  const f = fixture();
  const premium = { variantId: "premium-100", quantity: 1 };
  const data = f.input([f.set("big-boss", 6), premium]);
  assert.equal(data.expectedSubtotalMinor, 9795000);
  await f.create(data);
  const extra = f.input([f.set("big-boss", 6), { ...premium, quantity: 2 }]);
  assert.equal(extra.expectedSubtotalMinor, 10260000);
  await assert.rejects(f.create(extra), /STOCK/);
  assert.equal(f.stock("premium-100").reserved, 7);
  const row = f.rowsBySet[0]!;
  for (const price of [10000000, 10000001]) {
    row.data.regularPriceMinor = 11000000;
    row.data.priceMinor = price;
    const exact = {
      ...f.input([{ ...f.set("christmas"), priceMinor: price }]),
      expectedTotalMinor: price,
      expectedSubtotalMinor: price,
    };
    if (price === 10000000) await f.create(exact);
    else await assert.rejects(f.create(exact), /STOCK/);
  }
});

test(
  "Firestore emulator serializes a set and a loose jar competing for the last pack",
  { skip: !process.env.FIRESTORE_EMULATOR_HOST },
  async (t) => {
    const host = process.env.FIRESTORE_EMULATOR_HOST!;
    assert.match(host, /^127\.0\.0\.1:\d+$/);
    const { Firestore } = await import("@google-cloud/firestore");
    const db = new Firestore({
      projectId: "demo-sets-" + randomUUID().slice(0, 8),
      host,
      ssl: false,
    });
    t.after(() => db.terminate());
    const f = fixture(db);
    Object.assign(f.stock(), { quantity: 1, batches: [f.stock().batches[0]] });
    await Promise.all([...f.rows].map(([key, row]) => db.doc(key).set(row)));
    const result = await Promise.allSettled([
      f.create(f.input([f.set("christmas")])),
      f.create(f.input([f.loose])),
    ]);
    assert.equal(result.filter((r) => r.status === "fulfilled").length, 1);
    assert.match(
      String(result.find((r) => r.status === "rejected")?.reason),
      /STOCK/,
    );
    assert.equal(
      (await db.doc(jars + "/sterlet").get()).get(
        "data.stock.sterlet-50.reserved",
      ),
      1,
    );
    assert.equal(
      (await db.collection("orderBooks/development/orders").get()).size,
      1,
    );
  },
);

test("production mixed orders require the production catalogue and settle after the switch is off", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: last });
  const previous = process.env;
  process.env = { ...previous };
  t.after(() => {
    process.env = previous;
  });
  const f = fixture();
  const data = f.input();
  process.env.APP_ENV = "production";
  process.env.VERCEL_ENV = "production";
  await assert.rejects(f.create(data), /STOCK/);
  process.env.FIREBASE_PROJECT_ID = "caviar-berry-prod";
  process.env.PROMO_SETS_ENABLED = "false";
  await assert.rejects(f.create(data), /STOCK/);
  assert.equal(f.stock().reserved, 0);
  process.env.PROMO_SETS_ENABLED = "true";
  const order = await f.payment.ensureInvoice(await f.create(data));
  assert.equal(order.inventoryState, "reserved");
  assert.equal(f.stock().reserved, 3);
  assert.equal(f.jobs().length, 0);
  process.env.PROMO_SETS_ENABLED = "false";
  await assert.rejects(f.create(data), /STOCK/);
  const paid = await f.payment.applyPayment(event(order), "webhook");
  assert.equal(paid.payment.status, "paid");
  assert.equal(paid.inventoryState, "consumed");
  assert.equal(f.stock().quantity, 97);
  assert.equal(f.stock().reserved, 0);
});

test("only published offers on managed checkout can sell", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: last });
  const f = fixture();
  const data = f.input();
  for (const [key, value] of Object.entries({
    CHECKOUT_ENABLED: "false",
    CATALOG_SOURCE: "local",
    APP_ENV: "production",
    PROMO_SETS_ENABLED: "false",
  })) {
    const before = process.env[key]!;
    process.env[key] = value;
    await assert.rejects(f.create(data), /STOCK|DISABLED/);
    process.env[key] = before;
  }
  const original = process.env.NODE_ENV;
  Object.assign(process.env, { NODE_ENV: "development" });
  t.after(() => {
    if (original === undefined) Reflect.deleteProperty(process.env, "NODE_ENV");
    else Object.assign(process.env, { NODE_ENV: original });
  });
  process.env.PROMO_SETS_LOCAL_CATALOG = "true";
  await assert.rejects(f.create(data), /STOCK/);
  process.env.PROMO_SETS_LOCAL_CATALOG = "false";
  f.rowsBySet[0]!.archived = true;
  await assert.rejects(f.create(data), /STOCK/);
  f.rowsBySet[0]!.archived = false;
  f.rows.get(jars + "/sterlet")!.published = false;
  await assert.rejects(f.create(data), /STOCK/);
  assert.equal(f.stock().reserved, 0);
});

test("availability threshold invalidates shared catalog on both reserve and release", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: last });
  const f = fixture();
  f.stock("trout-200").reserved = 97;
  const order = await f.payment.ensureInvoice(
    await f.create(f.input([f.set("anti-stress")])),
  );
  assert.equal(f.stock("trout-200").reserved, 99);
  assert.deepEqual(f.stale, [["store-catalog-caviar", { expire: 0 }]]);
  await f.payment.applyPayment(event(order, "failure"), "webhook");
  assert.equal(f.stock("trout-200").reserved, 97);
  assert.deepEqual(f.stale, [
    ["store-catalog-caviar", { expire: 0 }],
    ["store-catalog-caviar", { expire: 0 }],
  ]);
  assert.deepEqual(f.jobs(), []);
});

test("set orders respect unpaid contact limits and leave card payment available", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: last });
  const f = fixture(),
    data = f.input([f.set("christmas")]);
  for (const method of ["invoice", "transfer", "invoice"] as const) {
    data.contact.payment = method;
    await f.create(data);
  }
  for (const method of ["invoice", "transfer"] as const) {
    data.contact.payment = method;
    await assert.rejects(f.create(data), /UNPAID/);
  }
  data.contact.payment = "online";
  await f.create(data);
  assert.equal(f.stock().quantity, 97);
  assert.equal(f.stock().reserved, 1);
  assert.equal(f.jobs().length, 6);
});

test("a confirmed charge followed by a refund does not automatically restock or send mail again", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: last });
  const f = fixture();
  const order = await f.payment.ensureInvoice(await f.create());
  await f.payment.applyPayment(event(order), "webhook");
  const reversed = event(order, "reversed", 3000);
  const result = await f.payment.applyPayment(reversed, "webhook");
  assert.equal(result.payment.status, "refunded");
  assert.equal(result.status, "dispute");
  await f.payment.applyPayment(reversed, "scheduled");
  assert.equal(f.jobs().length, 2);
  assert.equal(f.stock().quantity, 97);
});

test("the sales quantity cap is per row, not per aggregate stock movement", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: last });
  const f = fixture();
  const row = f.rowsBySet[1]!;
  row.data.priceMinor = 10000;
  const data = f.input([{ ...f.set("anti-stress", 50), priceMinor: 10000 }]);
  data.expectedSubtotalMinor = data.expectedTotalMinor = 500000;
  const order = await f.create(data);
  assert.equal(
    order.inventoryLines?.find((i) => i.variantId === "trout-200")?.quantity,
    100,
  );
  assert.equal(f.stock("trout-200").reserved, 100);
});

test("only an authentic raw webhook can consume the set reservation after midnight", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: last });
  const f = fixture();
  const order = await f.payment.ensureInvoice(await f.create());
  const keys = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const key = Buffer.from(
    keys.publicKey.export({ type: "spki", format: "pem" }),
  ).toString("base64");
  const { POST } = serverModule<
    typeof import("../../src/app/api/payments/mono/webhook/route.ts")
  >("src/app/api/payments/mono/webhook/route.ts", {
    ...f.mocks,
    "next/server": { after: () => {} },
    [resolve("src/lib/server/payments/mono.ts")]: {
      monoPublicKey: async () => key,
    },
  });
  const body = JSON.stringify(event(order, "success", 2000));
  const signature = createSign("SHA256")
    .update(body)
    .sign(keys.privateKey, "base64");
  const send = (payload: string) =>
    POST(
      new Request("http://localhost/api/payments/mono/webhook", {
        method: "POST",
        body: payload,
        headers: { "x-sign": signature },
      }),
    );
  t.mock.timers.tick(2000);
  assert.equal((await send(body + " ")).status, 401);
  assert.equal(f.stock().reserved, 3);
  assert.equal(f.jobs().length, 0);
  assert.equal((await send(body)).status, 200);
  assert.equal((await send(body)).status, 200);
  assert.equal(f.stock().reserved, 0);
  assert.equal(f.stock().quantity, 97);
  assert.equal(f.jobs().length, 2);
  assert.equal(f.alerts.filter((a) => a[0] === "order").length, 1);
});

test("pausing a set rejects stale baskets without locking its jars or other sets", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: last });
  const f = fixture(),
    data = f.input([f.set("good-company")]);
  Object.assign(f.rowsBySet.find((row) => row.id === "good-company")!.data, {
    manualOutOfStock: true,
  });
  const before = structuredClone(f.rows);
  await assert.rejects(f.create(data), /STOCK/);
  assert.deepEqual(f.rows, before);
  await f.create(
    f.input([{ variantId: "trout-200", quantity: 1 }, f.set("christmas")]),
  );
  assert.equal(f.stock("trout-200").reserved, 2);
});

test("a card pause blocks loose trout but reserves shared stock for the three open sets", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: last });
  for (const locale of ["ua", "en"] as const) {
    const f = fixture();
    const data = f.rows.get(jars + "/trout")!.data as ReturnType<
      typeof initialCaviar
    >[number]["data"];
    data.manualOutOfStock = true;
    f.rowsBySet.find(
      (row) => row.id === "good-company",
    )!.data.manualOutOfStock = true;
    const open = [f.set("christmas"), f.set("anti-stress"), f.set("big-boss")];
    const buy = (items: typeof open) => f.create({ ...f.input(items), locale });
    f.stock("trout-200").reserved = 98;
    f.stock("trout-500").reserved = 98;
    const before = structuredClone(f.rows);
    for (const variantId of ["trout-100", "trout-200", "trout-500"]) {
      const loose = { variantId, quantity: 1 };
      await assert.rejects(buy([loose]), /STOCK/);
      await assert.rejects(buy([f.set("christmas"), loose]), /STOCK/);
    }
    await assert.rejects(buy([f.set("good-company")]), /STOCK/);
    await assert.rejects(buy(open), /STOCK/);
    assert.deepEqual(f.rows, before);
    f.stock("trout-200").reserved = 97;
    const order = await buy(open);
    assert.equal(order.lines.length, 3);
    assert.equal(f.stock("trout-200").reserved, 100);
    assert.equal(f.stock("trout-500").reserved, 100);
    await assert.rejects(buy([f.set("christmas")]), /STOCK/);
    const invoice = await f.payment.ensureInvoice(order);
    const paid = await f.payment.applyPayment(event(invoice), "webhook");
    assert.equal(paid.inventoryState, "consumed");
    assert.equal(f.stock("trout-200").quantity, 97);
    assert.equal(f.stock("trout-200").reserved, 97);
    assert.equal(f.stock("trout-500").quantity, 98);
    assert.equal(f.stock("trout-500").reserved, 98);
  }
});

test("a pack pause still blocks the component, including during a card pause", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: last });
  for (const whole of [true, false]) {
    const f = fixture();
    const data = f.rows.get(jars + "/trout")!.data as ReturnType<
      typeof initialCaviar
    >[number]["data"];
    data.manualOutOfStock = whole;
    for (const locale of ["ua", "en"] as const)
      data.copy[locale].variants.find(
        (v) => v.id === "trout-200",
      )!.manualOutOfStock = true;
    const before = structuredClone(f.rows);
    await assert.rejects(
      f.create(f.input([{ variantId: "trout-200", quantity: 1 }])),
      /STOCK/,
    );
    await assert.rejects(f.create(f.input([f.set("christmas")])), /STOCK/);
    assert.deepEqual(f.rows, before);
    await f.create(
      f.input(
        whole ? [f.set("big-boss")] : [{ variantId: "trout-500", quantity: 1 }],
      ),
    );
  }
});
