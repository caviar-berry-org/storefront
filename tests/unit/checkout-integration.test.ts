import assert from "node:assert/strict";
import test from "node:test";
import { resolve } from "node:path";
import { randomUUID, generateKeyPairSync, createSign } from "node:crypto";
import { memoryFirestore } from "../helpers/firestore.ts";
import { serverModule } from "../helpers/server-module.ts";
import { initialCaviar } from "../../src/lib/catalog-fixtures.ts";
import { productView } from "../../src/domain/managed-catalog.ts";
import { catalogCollections } from "../../src/lib/catalog-collections.ts";
import {
  availabilityChanged,
  reserveStock,
  consumeStock,
  releaseStock,
} from "../../src/domain/checkout-stock.ts";
import {
  monoActivityStatus,
  paymentTransition,
  verifyMonoSignature,
  type MonoInvoice,
} from "../../src/domain/payment.ts";
import {
  promotionCampaign,
  promotionEligibleSubtotal,
  promotionTotals,
  promotionUsable,
} from "../../src/domain/promotion.ts";
import type { Order } from "../../src/domain/orders.ts";
import { consentCookie, serializeConsent } from "../../src/domain/consent.ts";
import { tracking } from "../../src/content/tracking.ts";

function fixture(quantity = 2) {
  process.env.APP_ENV = "development";
  process.env.FIREBASE_PROJECT_ID = "caviar-berry-dev";
  process.env.CATALOG_SOURCE = "firestore";
  process.env.CHECKOUT_ENABLED = "true";
  const memory = memoryFirestore();
  const record = structuredClone(
    initialCaviar().find((row) => row.id === "premium")!,
  );
  record.data.copy.ua.variants[0]!.priceMinor = 10000;
  record.data.copy.en.variants[0]!.priceMinor = 10000;
  const pack = record.data.copy.ua.variants[0]!;
  pack.available = true;
  record.data.copy.en.variants[0]!.available = true;
  record.data.stock[pack.id] = {
    quantity,
    reserved: 0,
    batches: [{ code: "TEST", expiresOn: "2099-12-31", quantity: 2 }],
  };
  memory.rows.set(
    `${catalogCollections.caviar.records}/${record.id}`,
    record as unknown as Record<string, unknown>,
  );
  const product = productView(record.data, "ua", "2026-11-11", true);
  let invoices = 0;
  let failInvoice = false;
  const stale: [string, unknown][] = [];
  const mocks = {
    "next/cache": {
      unstable_cache: (fn: unknown) => fn,
      revalidateTag: (tag: string, profile: unknown) => {
        stale.push([tag, profile]);
      },
    },
    [resolve("src/lib/server/firestore.ts")]: {
      firebaseAdminDatabase: () => memory.db,
    },
    [resolve("src/lib/server/catalog/storefront.ts")]: {
      freshCaviar: async () => [product],
      storefrontCaviar: async () => [product],
    },
    [resolve("src/lib/server/delivery/nova-poshta.ts")]: {
      resolveDelivery: async () => ({
        city: "Київ",
        cityRef: "city",
        branchRef: "branch",
        destination: "Відділення 1",
      }),
    },
    [resolve("src/lib/server/payments/mono.ts")]: {
      assertMonoReady: () => {},
      createMonoInvoice: async () => {
        invoices++;
        if (failInvoice) throw new Error("Unknown acceptance.");
        return {
          invoiceId: "invoice_test",
          pageUrl: "https://pay.monobank.ua/test",
        };
      },
      monoInvoiceStatus: async () => ({}),
    },
    "firebase-admin/firestore": {
      FieldValue: { delete: () => ({ __delete: true }) },
    },
  };
  const creation = serverModule<
    typeof import("../../src/lib/server/checkout/create-order.ts")
  >("src/lib/server/checkout/create-order.ts", mocks);
  const payment = serverModule<
    typeof import("../../src/lib/server/checkout/payment.ts")
  >("src/lib/server/checkout/payment.ts", mocks);
  const input = {
    contact: {
      name: "Test Customer",
      phone: "+380991234567",
      email: "test@example.com",
      city: "Київ",
      address: "1",
      delivery: "branch" as const,
      payment: "online" as const,
      consent: true,
      comment: "",
    },
    items: [{ variantId: pack.id, quantity: 1 }],
    locale: "ua" as const,
    expectedSubtotalMinor: 10000,
    expectedTotalMinor: 10000,
  };
  return {
    ...memory,
    mocks,
    stale,
    record,
    pack,
    product,
    creation,
    payment,
    input,
    invoices: () => invoices,
    failInvoice: () => {
      failInvoice = true;
    },
  };
}
const success = (
  order: Order,
  status: MonoInvoice["status"] = "success",
  modifiedDate = "2026-11-11T20:00:00Z",
): MonoInvoice => ({
  invoiceId: "invoice_test",
  reference: order.id,
  amount: order.totalMinor,
  ccy: 980,
  status,
  modifiedDate,
});

const purchaseSecret = "synthetic-measurement-protocol-secret";
const purchaseGrant = "a".repeat(32);

function purchaseHarness(
  f: ReturnType<typeof fixture>,
  key: string,
  order: Order,
) {
  const analytics = serverModule<
    typeof import("../../src/lib/server/purchase-analytics.ts")
  >("src/lib/server/purchase-analytics.ts", f.mocks);
  const token = analytics.sealPurchaseContext(
    purchaseSecret,
    order,
    purchaseGrant,
    {
      grant: purchaseGrant,
      clientId: "12345.67890",
      sessionId: Math.floor(order.createdAt / 1000),
    },
  )!;
  const context = analytics.openPurchaseContext(
    purchaseSecret,
    order.id,
    purchaseGrant,
    token,
    Date.now(),
  )!;
  const report = (signal = new AbortController().signal) =>
    analytics.deliverPurchase(order.id, key, context, purchaseSecret, signal);
  return { analytics, token, context, report };
}

test("checkout logs whether it saved purchase context without exposing checkout data", async (t) => {
  const f = fixture(3);
  const analytics = serverModule<
    typeof import("../../src/lib/server/purchase-analytics.ts")
  >("src/lib/server/purchase-analytics.ts", f.mocks);
  const cookieValues = new Map<string, string>();
  const { POST } = serverModule<
    typeof import("../../src/app/api/checkout/route.ts")
  >("src/app/api/checkout/route.ts", {
    ...f.mocks,
    "next/server": { after: () => {} },
    "next/headers": {
      cookies: async () => ({
        get: (name: string) => ({ value: cookieValues.get(name) }),
        set: (name: string, value: string) => cookieValues.set(name, value),
      }),
    },
    "@/lib/server/purchase-analytics": {
      ...analytics,
      purchaseAnalyticsSecret: () => purchaseSecret,
    },
  });
  const diagnostics = t.mock.method(console, "info", () => {});
  const origin = tracking.google.origin;
  const checkout = (key = randomUUID(), purchase?: object) =>
    POST(
      new Request(`${origin}/api/checkout`, {
        method: "POST",
        headers: {
          origin,
          "content-type": "application/json",
          "idempotency-key": key,
        },
        body: JSON.stringify({ ...f.input, purchase }),
      }),
    );

  assert.equal((await checkout()).status, 201);
  cookieValues.set(
    consentCookie,
    serializeConsent({
      version: tracking.consentVersion,
      decidedAt: Date.now(),
      analytics: true,
      marketing: false,
      purchaseGrant,
    }),
  );
  assert.equal((await checkout()).status, 201);
  const key = randomUUID();
  const purchase = {
    grant: purchaseGrant,
    clientId: "12345.67890",
    sessionId: Math.floor(Date.now() / 1000),
  };
  const created = await checkout(key, purchase);
  assert.equal(created.status, 201);
  const { orderId } = await created.json();
  assert.ok(cookieValues.get(analytics.purchaseCookieName(orderId)));
  assert.equal((await checkout(key, purchase)).status, 201);
  assert.equal(f.invoices(), 3);
  assert.deepEqual(
    diagnostics.mock.calls.map(({ arguments: args }) => args),
    [
      ["[ga4.purchase] skipped checkout grant_missing"],
      ["[ga4.purchase] skipped checkout identifiers_missing"],
      ["[ga4.purchase] checkout context_saved"],
    ],
  );
});

test("a delivery outage before commit returns localized feedback and simultaneous retries create one invoice", async (t) => {
  const f = fixture();
  const jobs: (() => Promise<unknown>)[] = [];
  const queued: string[] = [];
  const topics: string[] = [];
  let clock = Date.now();
  t.mock.method(Date, "now", () => clock);
  const previousFlag = process.env.CHECKOUT_DELIVERY_FOLLOWUP_ENABLED;
  process.env.CHECKOUT_DELIVERY_FOLLOWUP_ENABLED = "true";
  t.after(() => {
    if (previousFlag === undefined)
      delete process.env.CHECKOUT_DELIVERY_FOLLOWUP_ENABLED;
    else process.env.CHECKOUT_DELIVERY_FOLLOWUP_ENABLED = previousFlag;
  });
  const mocks: Record<string, unknown> = {
    ...f.mocks,
    "next/cache": {
      ...f.mocks["next/cache"],
      unstable_cache: (fn: unknown) => fn,
    },
    "next/server": { after: (job: () => Promise<unknown>) => jobs.push(job) },
    "./followup-queue": {
      enqueueFollowup: async (id: string) => {
        queued.push(id);
      },
    },
    "../notify/telegram": {
      sendTopicMessage: async (_topic: unknown, text: string) => {
        topics.push(text);
        return { state: "sent" };
      },
    },
    "next/headers": {
      cookies: async () => ({ get: () => undefined, set: () => {} }),
    },
  };
  delete mocks[resolve("src/lib/server/delivery/nova-poshta.ts")];
  const route = serverModule<
    typeof import("../../src/app/api/checkout/route.ts")
  >("src/app/api/checkout/route.ts", mocks);
  const cityRef = randomUUID(),
    branchRef = randomUUID();
  let key = randomUUID();
  const input = {
    ...f.input,
    contact: { ...f.input.contact, cityRef, branchRef },
  };
  const origin = "http://127.0.0.1:3100";
  const send = (locale: string, payload: unknown = input) =>
    route.POST(
      new Request(origin + "/api/checkout", {
        method: "POST",
        headers: {
          origin,
          "content-type": "application/json",
          "x-storefront-locale": locale,
          "idempotency-key": key,
        },
        body: JSON.stringify(payload),
      }),
    );
  const previous = process.env.NOVA_POSHTA_API_KEY;
  process.env.NOVA_POSHTA_API_KEY = "test-only";
  t.after(() => {
    if (previous === undefined) delete process.env.NOVA_POSHTA_API_KEY;
    else process.env.NOVA_POSHTA_API_KEY = previous;
  });
  assert.equal((await send("ua", { ...input, website: "trap" })).status, 400);
  assert.equal(
    (
      await send("ua", {
        ...input,
        contact: { ...input.contact, email: "invalid" },
      })
    ).status,
    422,
  );
  assert.equal(jobs.length, 0);
  let available = false;
  t.mock.method(
    globalThis,
    "fetch",
    async (_url: string, init: RequestInit) => {
      if (!available) return new Response(null, { status: 503 });
      const city = JSON.parse(String(init.body)).calledMethod === "getCities";
      return Response.json({
        success: true,
        data: [
          city
            ? { Ref: cityRef, Description: "City" }
            : {
                Ref: branchRef,
                CityRef: cityRef,
                Description: "Branch",
                TypeOfWarehouse: cityRef,
                WarehouseStatus: "Working",
                CategoryOfWarehouse: "Branch",
                DenyToSelect: "0",
              },
        ],
      });
    },
  );
  t.mock.method(console, "error", () => {});
  for (const [locale, message] of [
    ["ua", "Не вдалося підтвердити доставку"],
    ["en", "We couldn’t confirm delivery"],
  ]) {
    const failed = await send(locale!);
    assert.equal(failed.status, 503);
    const result = await failed.json();
    assert.equal(result.code, "DELIVERY_UNAVAILABLE");
    assert.ok(result.message.startsWith(message));
    assert.equal(f.invoices(), 0);
    assert.equal(f.rows.size, 1);
  }
  await Promise.all(jobs.splice(0).map((job) => job()));
  assert.equal(queued.length, 1);
  assert.equal(topics.length, 1);
  key = randomUUID();
  clock += 32_000;
  available = true;
  const results = await Promise.all([send("ua"), send("ua")]);
  assert.deepEqual(
    results.map((r) => r.status),
    [201, 201],
  );
  const orders = await Promise.all(results.map((r) => r.json()));
  assert.equal(orders[0].orderId, orders[1].orderId);
  assert.equal(f.invoices(), 1);
  clock += 30 * 60_000;
  const { checkDeliveryIncident } = serverModule<
    typeof import("../../src/lib/server/checkout/delivery-followup.ts")
  >("src/lib/server/checkout/delivery-followup.ts", mocks);
  await checkDeliveryIncident(queued[0]!);
  assert.equal(
    f.rows.get("checkoutDeliveryIncidents/" + queued[0])?.state,
    "resolved",
  );
  assert.equal(topics.length, 1);
  assert.equal(
    [...f.rows.keys()].filter((k) => k.endsWith("/notifications/paid")).length,
    0,
  );
});

test("purchase endpoint requires a current grant from the browser that placed the order", async (t) => {
  const f = fixture();
  const key = randomUUID();
  const order = await f.creation.createOrder(f.input, key, "test");
  await f.payment.ensureInvoice(order);
  await f.payment.applyPayment(success(order), "webhook");
  const { analytics, token } = purchaseHarness(f, key, order);
  const origin = tracking.google.origin;
  const env = {
    APP_ENV: "production",
    SITE_URL: origin,
    GA4_MP_API_SECRET: purchaseSecret,
  };
  assert.equal(analytics.purchaseAnalyticsSecret(env), undefined);
  assert.equal(
    analytics.purchaseAnalyticsSecret({
      ...env,
      GA4_PURCHASE_ENABLED: "true",
      VERCEL_ENV: "preview",
    }),
    undefined,
  );
  assert.equal(
    analytics.purchaseAnalyticsSecret({
      ...env,
      GA4_PURCHASE_ENABLED: "true",
    }),
    purchaseSecret,
  );
  const cookies = new Map(
    [`ucb-order-${order.id}`, analytics.purchaseCookieName(order.id)].map(
      (name, index) => [name, index ? token : key],
    ),
  );
  const { POST } = serverModule<
    typeof import("../../src/app/api/orders/[orderId]/purchase/route.ts")
  >("src/app/api/orders/[orderId]/purchase/route.ts", {
    "next/headers": {
      cookies: async () => ({
        get: (name: string) => ({ value: cookies.get(name) }),
      }),
    },
    "@/lib/server/purchase-analytics": {
      ...analytics,
      purchaseAnalyticsSecret: () => purchaseSecret,
    },
  });
  const http = t.mock.method(
    globalThis,
    "fetch",
    async () => new Response(null, { status: 204 }),
  );
  const diagnostics = t.mock.method(console, "info", () => {});
  const post = (source: string = origin, target: string = origin) =>
    POST(
      new Request(target + "/api/orders/" + order.id + "/purchase", {
        method: "POST",
        headers: { origin: source },
      }),
      { params: Promise.resolve({ orderId: order.id }) },
    );

  assert.equal((await post()).status, 204);
  assert.equal(http.mock.callCount(), 0);
  const grant = (purchaseGrant: string) =>
    serializeConsent({
      version: tracking.consentVersion,
      decidedAt: Date.now(),
      analytics: true,
      marketing: false,
      purchaseGrant,
    });
  cookies.set(consentCookie, grant("b".repeat(32)));
  assert.equal((await post()).status, 204);
  assert.equal(http.mock.callCount(), 0);
  cookies.set(consentCookie, grant(purchaseGrant));
  assert.equal((await post("https://elsewhere.example")).status, 204);
  assert.equal(http.mock.callCount(), 0);
  assert.equal((await post(origin, "https://elsewhere.example")).status, 204);
  assert.equal(http.mock.callCount(), 0);
  cookies.delete(analytics.purchaseCookieName(order.id));
  assert.equal((await post()).status, 204);
  assert.equal(http.mock.callCount(), 0);
  cookies.set(analytics.purchaseCookieName(order.id), token);
  assert.equal((await post()).status, 204);
  assert.equal(http.mock.callCount(), 1);
  assert.deepEqual(
    diagnostics.mock.calls.map(({ arguments: args }) => args),
    [
      ["[ga4.purchase] skipped receipt grant_missing"],
      ["[ga4.purchase] skipped receipt context_invalid"],
      ["[ga4.purchase] skipped receipt origin_mismatch"],
      ["[ga4.purchase] skipped receipt context_missing"],
    ],
  );
});

test("purchase requires a paid snapshot after racing mono reports and sends once even if GA4 fails", async (t) => {
  const f = fixture();
  const key = randomUUID();
  const order = await f.creation.createOrder(f.input, key, "test");
  const { report } = purchaseHarness(f, key, order);
  const http = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("Synthetic timeout");
  });
  const diagnostics = t.mock.method(console, "info", () => {});
  await report();
  assert.equal(http.mock.callCount(), 0);
  await f.payment.ensureInvoice(order);
  await f.payment.applyPayment(success(order, "expired"), "scheduled");
  const invoice = success(order, "success", "2026-11-11T20:01:00Z");
  await Promise.all([
    f.payment.applyPayment(invoice, "webhook"),
    f.payment.applyPayment(invoice, "scheduled"),
    f.payment.applyPayment(invoice, "webhook"),
  ]);
  const path = `orderBooks/development/orders/${order.id}`;
  const paid = f.rows.get(path)! as unknown as Order;
  assert.equal(paid.status, "dispute");
  assert.equal(paid.payment.status, "paid");
  assert.equal(paid.inventoryState, "released");
  assert.equal(f.rows.get(`${path}/notifications/paid`)?.state, "pending");
  assert.equal(http.mock.callCount(), 0);
  const attempts = await Promise.allSettled([report(), report(), report()]);
  assert.equal(
    attempts.filter(({ status }) => status === "rejected").length,
    1,
  );
  assert.equal(http.mock.callCount(), 1);
  assert.deepEqual(
    diagnostics.mock.calls.map(({ arguments: args }) => args),
    [
      ["[ga4.purchase] skipped delivery payment_not_confirmed"],
      ["[ga4.purchase] skipped delivery already_attempted"],
      ["[ga4.purchase] skipped delivery already_attempted"],
    ],
  );
  assert.deepEqual(f.rows.get(path), paid);
  const [url, init] = http.mock.calls[0]!.arguments as unknown as [
    URL,
    RequestInit,
  ];
  assert.equal(url.origin, "https://www.google-analytics.com");
  const payload = JSON.parse(String(init.body));
  assert.equal(payload.timestamp_micros, paid.payment.paidAt! * 1000);
  assert.equal(payload.events[0].params.transaction_id, order.number);
  assert.equal(payload.events[0].params.items[0].item_id, f.pack.id);
  assert.equal(payload.consent.ad_user_data, "DENIED");
  assert.equal(JSON.stringify(payload).includes(order.customer.email!), false);
});

for (const method of ["transfer", "invoice"] as const) {
  test(`purchase sees manually confirmed ${method} and a late payment has no stale session`, async (t) => {
    const f = fixture();
    const key = randomUUID();
    const order = await f.creation.createOrder(
      { ...f.input, contact: { ...f.input.contact, payment: method } },
      key,
      "test",
    );
    const { report, analytics, token } = purchaseHarness(f, key, order);
    const http = t.mock.method(
      globalThis,
      "fetch",
      async () => new Response(null, { status: 204 }),
    );
    const stored = `orderBooks/development/orders/${order.id}`;
    assert.equal(order.payment.status, "pending");
    await report();
    assert.equal(http.mock.callCount(), 0);
    assert.equal(
      analytics.openPurchaseContext(
        purchaseSecret,
        order.id,
        "b".repeat(32),
        token,
        Date.now(),
      ),
      null,
    );
    assert.equal(
      analytics.openPurchaseContext(
        purchaseSecret,
        "other-order",
        purchaseGrant,
        token,
        Date.now(),
      ),
      null,
    );
    assert.equal(
      analytics.openPurchaseContext(
        purchaseSecret,
        order.id,
        purchaseGrant,
        token,
        order.createdAt + analytics.purchaseContextMaxAge * 1000,
      ),
      null,
    );
    assert.equal(
      analytics.sealPurchaseContext(
        purchaseSecret,
        {
          ...order,
          lines: [{ ...order.lines[0]!, productId: "checkout-test" }],
        },
        purchaseGrant,
        { grant: purchaseGrant, clientId: "12345.67890" },
      ),
      undefined,
    );

    const { changeOrder } = serverModule<
      typeof import("../../src/lib/server/orders/update.ts")
    >("src/lib/server/orders/update.ts", f.mocks);
    const late = order.createdAt + 2 * 86400 * 1000;
    const clock = t.mock.method(Date, "now", () => late);
    await changeOrder(order.id, { uid: "test" }, { action: "viewed" });
    const changed = await changeOrder(
      order.id,
      { uid: "test" },
      { action: "payment" },
      order.revision + 1,
    );
    assert.deepEqual(changed, { changed: true, activeChanged: false });
    const skipped = new AbortController();
    skipped.abort();
    await report(skipped.signal);
    assert.equal(http.mock.callCount(), 0);
    await report();
    assert.equal(http.mock.callCount(), 1);
    const [, init] = http.mock.calls[0]!.arguments as unknown as [
      URL,
      RequestInit,
    ];
    const payload = JSON.parse(String(init.body));
    assert.equal(payload.events[0].params.session_id, undefined);
    assert.equal(payload.timestamp_micros, late * 1000);
    assert.equal(f.rows.get(`${stored}/notifications/paid`)?.state, "pending");
    clock.mock.restore();
  });
}

test("checkout commits one order/customer/reservation; identical retries bypass unavailable stock and conflicting bodies fail", async () => {
  const f = fixture();
  const key = randomUUID();
  const order = await f.creation.createOrder(f.input, key, "test");
  assert.equal(order.inventoryState, "reserved");
  assert.equal(
    f.rows.get(`${catalogCollections.caviar.records}/premium`)?.revision,
    f.record.revision + 1,
  );
  const retry = await f.creation.createOrder(f.input, key, "test");
  assert.equal(retry.id, order.id);
  assert.equal("replayed" in order, false);
  assert.equal("replayed" in retry && retry.replayed, true);
  assert.equal(
    [...f.rows.keys()].filter((path) =>
      /^orderBooks\/development\/orders\/[^/]+$/.test(path),
    ).length,
    1,
  );
  assert.equal(
    [...f.rows.values()].find((row) => row.orderCount)?.orderCount,
    1,
  );
  await assert.rejects(
    f.creation.createOrder(
      { ...f.input, contact: { ...f.input.contact, name: "Another Person" } },
      key,
      "test",
    ),
    /CONFLICT/,
  );
});
test("last-unit competition has one winner; stale prices and failed commits create no partial order", async () => {
  const f = fixture();
  const record = f.rows.get(
    `${catalogCollections.caviar.records}/premium`,
  )! as unknown as typeof f.record;
  record.data.stock[f.pack.id]!.quantity = 1;
  record.data.stock[f.pack.id]!.batches = [];
  const results = await Promise.allSettled([
    f.creation.createOrder(f.input, randomUUID(), "test"),
    f.creation.createOrder(f.input, randomUUID(), "test"),
  ]);
  assert.equal(
    results.filter((result) => result.status === "fulfilled").length,
    1,
  );
  const g = fixture();
  await assert.rejects(
    g.creation.createOrder(
      { ...g.input, expectedTotalMinor: 1 },
      randomUUID(),
      "test",
    ),
    /STOCK/,
  );
  assert.equal(
    [...g.rows.keys()].some((path) => path.startsWith("orderBooks/")),
    false,
  );
  g.unavailable();
  await assert.rejects(g.creation.createOrder(g.input, randomUUID(), "test"));
  assert.equal(
    [...g.rows.keys()].some((path) => path.startsWith("orderBooks/")),
    false,
  );
});
test("invoice claim prevents parallel duplicates and never recreates an ambiguously accepted invoice", async () => {
  const f = fixture();
  const order = await f.creation.createOrder(f.input, randomUUID(), "test");
  await Promise.all([
    f.payment.ensureInvoice(order),
    f.payment.ensureInvoice(order),
  ]);
  assert.equal(f.invoices(), 1);
  const g = fixture();
  const other = await g.creation.createOrder(g.input, randomUUID(), "test");
  g.failInvoice();
  await g.payment.ensureInvoice(other);
  const pending = await g.payment.ensureInvoice(other);
  assert.equal(g.invoices(), 1);
  assert.equal(pending.payment.invoiceState, "unknown");
});
test("paid webhook consumes stock and coupon once; replays, stale events and wrong amounts cannot corrupt state", async () => {
  const f = fixture();
  f.rows.set("promotionBooks/development/codes/UCB-TEST", {
    campaign: promotionCampaign,
    percent: 10,
    expiresAt: Date.now() + 86400000,
  });
  const order = await f.creation.createOrder(
    { ...f.input, promoCode: "UCB-TEST", expectedTotalMinor: 9000 },
    randomUUID(),
    "test",
  );
  await f.payment.ensureInvoice(order);
  const invoice = success(order);
  await f.payment.applyPayment(invoice, "webhook");
  await f.payment.applyPayment(invoice, "webhook");
  await f.payment.applyPayment(
    success(order, "processing", "2026-11-11T19:00:00Z"),
    "webhook",
  );
  const stored = f.rows.get(
    `orderBooks/development/orders/${order.id}`,
  )! as unknown as Order;
  assert.equal(stored.payment.status, "paid");
  assert.equal(stored.inventoryState, "consumed");
  const stock = (
    f.rows.get(
      `${catalogCollections.caviar.records}/premium`,
    )! as unknown as typeof f.record
  ).data.stock[f.pack.id]!;
  assert.equal(stock.quantity, 1);
  assert.equal(stock.reserved, 0);
  assert.equal(
    f.rows.get("promotionBooks/development/codes/UCB-TEST")?.consumedBy,
    order.id,
  );
  await assert.rejects(
    f.payment.applyPayment({ ...invoice, amount: 1 }, "webhook"),
  );
  await assert.rejects(
    f.payment.applyPayment({ ...invoice, invoiceId: "another" }, "webhook"),
  );
  assert.equal(
    f.rows.get(`orderBooks/development/orders/${order.id}/notifications/paid`)
      ?.state,
    "pending",
  );
});
test("failed payment releases reservations and coupon; subsequent late payment is marked for staff review", async () => {
  const f = fixture();
  const order = await f.creation.createOrder(f.input, randomUUID(), "test");
  await f.payment.ensureInvoice(order);
  const failed = await f.payment.applyPayment(
    success(order, "expired"),
    "scheduled",
  );
  assert.equal(failed.inventoryState, "released");
  const late = await f.payment.applyPayment(
    success(order, "success", "2026-11-11T20:01:00Z"),
    "webhook",
  );
  assert.equal(late.payment.status, "paid");
  assert.equal(late.status, "dispute");
});
test("mono activity records the real status, first source and safe decline code", async () => {
  const f = fixture();
  const order = await f.creation.createOrder(f.input, randomUUID(), "test");
  await f.payment.ensureInvoice(order);
  await f.payment.applyPayment(success(order, "created"), "webhook");
  const failure = { ...success(order, "failure"), errCode: "59" };
  await f.payment.applyPayment(failure, "staff");
  await f.payment.applyPayment(failure, "scheduled");
  await f.payment.applyPayment(
    {
      ...success(order, "failure", "2026-11-11T20:01:00Z"),
      errCode: "customer@example.com",
    },
    "webhook",
  );

  const events = [...f.rows.entries()].filter(([path]) =>
    path.includes(`/orders/${order.id}/activity/mono-`),
  );
  assert.equal(events.length, 3);
  const recorded = events.map(([path, data]) => ({
    legacyStatus: monoActivityStatus(path.split("/").at(-1)!),
    payment: data.mono,
  }));
  assert.deepEqual(recorded, [
    {
      legacyStatus: "created",
      payment: { status: "created", source: "webhook" },
    },
    {
      legacyStatus: "failure",
      payment: { status: "failure", source: "staff", failureCode: "59" },
    },
    {
      legacyStatus: "failure",
      payment: { status: "failure", source: "webhook" },
    },
  ]);
  assert.equal(
    monoActivityStatus("mono-invoice_1-1795961948000-expired"),
    "expired",
  );
  assert.equal(monoActivityStatus("manual-payment-id"), undefined);
  assert.equal(f.rows.has(`mailJobs/${order.id}-paid`), false);
});
test("mono infrastructure failures alert once while a card decline stays in the history", async (t) => {
  const f = fixture();
  const order = await f.creation.createOrder(f.input, randomUUID(), "test");
  await f.payment.ensureInvoice(order);
  const errors = t.mock.method(console, "error", () => {});
  const declined = { ...success(order, "failure"), errCode: "59" };
  await f.payment.applyPayment(declined, "webhook");
  assert.equal(errors.mock.callCount(), 0);

  const technical = {
    ...success(order, "failure", "2026-11-11T20:01:00Z"),
    errCode: "8003",
  };
  await f.payment.applyPayment(technical, "scheduled");
  await f.payment.applyPayment(technical, "webhook");
  const lines = errors.mock.calls.map((call) => call.arguments[0] as string);
  assert.equal(lines.length, 1);
  const alert = JSON.parse(lines[0]!.slice("[commerce] ".length));
  assert.equal(alert.event, "payment.provider_failure");
  assert.equal(alert.number, order.number);
  assert.equal(alert.provider, "failure");
  assert.equal(alert.status, "failed");
  assert.equal(alert.failureCode, "8003");
  assert.equal(alert.source, "scheduled");
  assert.equal(f.rows.has(`mailJobs/${order.id}-paid`), false);
});
test("offline acceptance consumes coupon immediately and never invents paid status", async () => {
  const f = fixture();
  f.rows.set("promotionBooks/development/codes/UCB-TEST", {
    campaign: promotionCampaign,
    percent: 10,
    expiresAt: Date.now() + 86400000,
  });
  const order = await f.creation.createOrder(
    {
      ...f.input,
      contact: { ...f.input.contact, payment: "transfer" },
      promoCode: "UCB-TEST",
      expectedTotalMinor: 9000,
    },
    randomUUID(),
    "test",
  );
  assert.equal(order.payment.status, "pending");
  assert.equal(order.inventoryState, "consumed");
  assert.equal(order.lines[0]!.batches?.[0]?.quantity, 1);
  assert.equal(
    f.rows.get("promotionBooks/development/codes/UCB-TEST")?.consumedBy,
    order.id,
  );
});
test("raw-body ECDSA signatures reject tampering and payment state is monotonic", () => {
  const keys = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const publicKey = Buffer.from(
    keys.publicKey.export({ type: "spki", format: "pem" }),
  ).toString("base64");
  const body = '{"amount":100}';
  const signer = createSign("SHA256");
  signer.update(body);
  signer.end();
  const signature = signer.sign(keys.privateKey, "base64");
  assert.ok(verifyMonoSignature(body, signature, publicKey));
  assert.equal(verifyMonoSignature(body + " ", signature, publicKey), false);
  assert.equal(verifyMonoSignature(body, "bad", publicKey), false);
  assert.equal(
    paymentTransition("paid", 0, {
      invoiceId: "x",
      amount: 100,
      ccy: 980,
      modifiedDate: "2026-11-11T20:00:00Z",
      status: "failure",
    }),
    null,
  );
});
test("promotion preserves legacy trout exclusions and supports new all-product scopes", () => {
  const rows = initialCaviar().map((row) => row.data.copy.ua);
  const trout = rows.find((row) => row.id === "trout")!;
  const premium = rows.find((row) => row.id === "premium")!;
  const lines = [
    ...trout.variants.map((v) => ({ variantId: v.id, quantity: 1 })),
    { variantId: premium.variants[0]!.id, quantity: 1 },
  ];
  const promo = {
    code: "UCB-TEST",
    percent: 10,
    excludedProductIds: ["trout"],
  };
  assert.equal(
    promotionEligibleSubtotal(lines, rows, promo),
    premium.variants[0]!.priceMinor,
  );
  assert.equal(
    promotionEligibleSubtotal(lines, rows, {
      ...promo,
      productIds: ["sterlet"],
    }),
    0,
  );
  assert.equal(
    promotionEligibleSubtotal(lines, rows, {
      ...promo,
      excludedProductIds: [],
    }),
    premium.variants[0]!.priceMinor +
      trout.variants.reduce((sum, v) => sum + v.priceMinor, 0),
  );
  assert.equal(promotionTotals(10000, promo, 5000).discountMinor, 500);
  const code = { percent: 10, expiresAt: Date.now() + 100000 };
  assert.ok(promotionUsable(code, Date.now()));
  assert.equal(
    promotionUsable({ ...code, consumedBy: "order" }, Date.now()),
    false,
  );
  assert.equal(
    promotionUsable({ ...code, reservedBy: "other" }, Date.now()),
    false,
  );
  assert.ok(
    promotionUsable({ ...code, reservedBy: "order" }, Date.now(), "order"),
  );
  assert.equal(
    promotionUsable({ ...code, expiresAt: null }, Date.now()),
    false,
  );
});
test("stock reserve/release is exact and batch dates do not block consumption", () => {
  const stock = {
    quantity: 3,
    reserved: 0,
    batches: [
      { code: "OLD", expiresOn: "2020-01-01", quantity: 1 },
      { code: "NEW", expiresOn: "2099-01-01", quantity: 2 },
    ],
  };
  const held = reserveStock(stock, 2, "2026-11-11");
  assert.equal(reserveStock(held, 1, "2026-11-11").reserved, 3);
  assert.throws(() => reserveStock(held, 2, "2026-11-11"));
  assert.deepEqual(releaseStock(held, 2), stock);
  const consumed = consumeStock(held, 2, "2026-11-11");
  assert.equal(consumed.quantity, 1);
  assert.equal(consumed.batches[0]?.code, "NEW");
});

test("past batch dates do not interrupt verified payment or stock consumption", async () => {
  const f = fixture();
  const order = await f.creation.createOrder(f.input, randomUUID(), "test");
  await f.payment.ensureInvoice(order);
  const record = f.rows.get(
    `${catalogCollections.caviar.records}/premium`,
  )! as unknown as typeof f.record;
  record.data.stock[f.pack.id]!.batches[0]!.expiresOn = "2000-01-01";
  const result = await f.payment.applyPayment(success(order), "webhook");
  assert.equal(result.payment.status, "paid");
  assert.notEqual(result.status, "dispute");
  assert.equal(result.inventoryState, "consumed");
});
test("offline cancellation restores the exact stock batches and keeps its consumed coupon", async () => {
  const f = fixture();
  f.rows.set("promotionBooks/development/codes/UCB-TEST", {
    campaign: promotionCampaign,
    percent: 10,
    expiresAt: Date.now() + 86400000,
  });
  const order = await f.creation.createOrder(
    {
      ...f.input,
      contact: { ...f.input.contact, payment: "transfer" },
      promoCode: "UCB-TEST",
      expectedTotalMinor: 9000,
    },
    randomUUID(),
    "test",
  );
  f.rows.set(`orderBooks/development/orders/${order.id}`, {
    ...f.rows.get(`orderBooks/development/orders/${order.id}`),
    status: "processing",
  });
  const { cancelOrder } = serverModule<
    typeof import("../../src/lib/server/orders/cancel.ts")
  >("src/lib/server/orders/cancel.ts", {
    [resolve("src/lib/server/firestore.ts")]: {
      firebaseAdminDatabase: () => f.db,
    },
  });
  const result = await cancelOrder(order.id, 1, { uid: "test-staff" });
  assert.ok("changed" in result && result.changed);
  const record = f.rows.get(
    `${catalogCollections.caviar.records}/premium`,
  )! as unknown as typeof f.record;
  assert.deepEqual(
    record.data.stock[f.pack.id],
    f.record.data.stock[f.pack.id],
  );
  assert.equal(
    f.rows.get("promotionBooks/development/codes/UCB-TEST")?.consumedBy,
    order.id,
  );
});
test("cancelling a paid order keeps the stock consumed and asks staff to return it", async () => {
  const f = fixture();
  const order = await f.creation.createOrder(f.input, randomUUID(), "test");
  await f.payment.ensureInvoice(order);
  const paid = await f.payment.applyPayment(success(order), "webhook");
  assert.equal(paid.payment.status, "paid");
  assert.equal(paid.inventoryState, "consumed");
  const path = `orderBooks/development/orders/${order.id}`;
  const stored = f.rows.get(path)!;
  f.rows.set(path, { ...stored, status: "processing" });
  const sold = structuredClone(
    (
      f.rows.get(
        `${catalogCollections.caviar.records}/premium`,
      )! as unknown as typeof f.record
    ).data.stock[f.pack.id],
  );
  const { cancelOrder } = serverModule<
    typeof import("../../src/lib/server/orders/cancel.ts")
  >("src/lib/server/orders/cancel.ts", {
    [resolve("src/lib/server/firestore.ts")]: {
      firebaseAdminDatabase: () => f.db,
    },
  });
  const result = await cancelOrder(order.id, stored.revision as number, {
    uid: "test-staff",
  });
  assert.ok("changed" in result && result.changed);
  const cancelled = f.rows.get(path)!;
  // The money arrived, so the jar may already be gone: cancelling must not
  // invent stock back. The admin says so before it runs and lists it after.
  assert.deepEqual(
    (
      f.rows.get(
        `${catalogCollections.caviar.records}/premium`,
      )! as unknown as typeof f.record
    ).data.stock[f.pack.id],
    sold,
  );
  assert.equal(cancelled.inventoryState, "consumed");
  const cancellation = cancelled.cancellation as Order["cancellation"];
  assert.equal(cancellation?.refundRequired, true);
  assert.equal(cancellation?.stockReturnRequired, true);
});
test("manual TTN is free-form, never gates fulfilment and mails only on request", async () => {
  const f = fixture();
  const order = await f.creation.createOrder(f.input, randomUUID(), "test");
  await f.payment.ensureInvoice(order);
  await f.payment.applyPayment(success(order), "webhook");
  const path = `orderBooks/development/orders/${order.id}`;
  const stored = f.rows.get(path)! as unknown as Order;
  let verified = 0;
  const { saveTracking } = serverModule<
    typeof import("../../src/lib/server/orders/tracking.ts")
  >("src/lib/server/orders/tracking.ts", {
    [resolve("src/lib/server/firestore.ts")]: {
      firebaseAdminDatabase: () => f.db,
    },
    [resolve("src/lib/server/delivery/nova-poshta.ts")]: {
      verifyTracking: async () => {
        verified++;
        return { statusCode: "1", checkedAt: Date.now() };
      },
    },
    "firebase-admin/firestore": {
      FieldValue: { delete: () => ({ __delete: true }) },
    },
  });
  const actor = { uid: "test-staff" };
  const shipments = () =>
    [...f.rows.keys()].filter((key) =>
      key.includes("/notifications/shipment-"),
    );

  // Packing may be skipped entirely, and a carrier number is not required.
  const free = await saveTracking(
    order.id,
    "  manual-parcel 7 ",
    stored.revision,
    actor,
    false,
  );
  assert.deepEqual(free, {
    changed: true,
    check: "skipped",
    notified: false,
  });
  assert.equal(
    (f.rows.get(path) as unknown as Order).delivery?.trackingNumber,
    "manual-parcel 7",
  );
  assert.equal(verified, 0);
  assert.deepEqual(shipments(), []);
  assert.equal(
    (f.rows.get(path) as unknown as Order).mail?.shipment,
    undefined,
  );

  // A waybill-shaped number is checked with the carrier, and the email is opt-in.
  const number = "20450000000000";
  // With order mail globally off, asking for it must not queue a job nobody sends.
  delete process.env.ORDER_EMAIL_ENABLED;
  assert.deepEqual(
    await saveTracking(order.id, number, stored.revision + 1, actor, true),
    { changed: true, check: "ok", notified: false },
  );
  assert.deepEqual(shipments(), []);
  process.env.ORDER_EMAIL_ENABLED = "true";
  await saveTracking(
    order.id,
    "manual-parcel 7",
    stored.revision + 2,
    actor,
    false,
  );
  const notified = await saveTracking(
    order.id,
    number,
    stored.revision + 3,
    actor,
    true,
  );
  assert.deepEqual(notified, { changed: true, check: "ok", notified: true });
  assert.equal(verified, 2);
  assert.equal(shipments().length, 1);
  assert.equal(
    (f.rows.get(path) as unknown as Order).mail?.shipment,
    "pending",
  );

  // The same number never produces a second email.
  assert.deepEqual(
    await saveTracking(order.id, number, stored.revision + 4, actor, true),
    { changed: false, check: "ok", notified: false },
  );
  assert.equal(shipments().length, 1);

  // Stale revisions are rejected, cancelled orders accept no number, only removal.
  assert.deepEqual(
    await saveTracking(order.id, number, stored.revision, actor, false),
    { error: "conflict" },
  );
  assert.deepEqual(
    await saveTracking(order.id, "ТТН/\\", stored.revision + 4, actor, false),
    { error: "invalid" },
  );
  f.rows.set(path, { ...f.rows.get(path), status: "cancelled" });
  assert.deepEqual(
    await saveTracking(order.id, number, stored.revision + 4, actor, false),
    { error: "invalid" },
  );
  const cleared = await saveTracking(
    order.id,
    "",
    stored.revision + 4,
    actor,
    false,
  );
  assert.deepEqual(cleared, {
    changed: true,
    check: "skipped",
    notified: false,
  });
  assert.equal(
    (f.rows.get(path) as unknown as Order).delivery?.trackingNumber,
    undefined,
  );
});
test("order notifications are accepted once; transport failure never rolls back the order", async () => {
  const f = fixture();
  const order = await f.creation.createOrder(
    { ...f.input, contact: { ...f.input.contact, payment: "transfer" } },
    randomUUID(),
    "test",
  );
  process.env.ORDER_EMAIL_ENABLED = "true";
  let sent = 0;
  const { deliverOrderNotifications } = serverModule<
    typeof import("../../src/lib/server/orders/notifications.ts")
  >("src/lib/server/orders/notifications.ts", {
    [resolve("src/lib/server/firestore.ts")]: {
      firebaseAdminDatabase: () => f.db,
    },
    [resolve("src/lib/server/mail/smtp.ts")]: {
      MailError: class extends Error {},
      sendMail: async () => {
        sent++;
        return {};
      },
    },
  });
  await Promise.all([
    deliverOrderNotifications(order.id),
    deliverOrderNotifications(order.id),
  ]);
  assert.equal(sent, 1);
  assert.equal(
    f.rows.get(
      `orderBooks/development/orders/${order.id}/notifications/created`,
    )?.state,
    "accepted",
  );
  const other = await f.creation.createOrder(
    {
      ...f.input,
      contact: {
        ...f.input.contact,
        payment: "transfer",
        email: "other@example.com",
      },
    },
    randomUUID(),
    "test",
  );
  const failed = serverModule<
    typeof import("../../src/lib/server/orders/notifications.ts")
  >("src/lib/server/orders/notifications.ts", {
    [resolve("src/lib/server/firestore.ts")]: {
      firebaseAdminDatabase: () => f.db,
    },
    [resolve("src/lib/server/mail/smtp.ts")]: {
      MailError: class extends Error {},
      sendMail: async () => {
        throw new Error("Disconnected after DATA");
      },
    },
  });
  await failed.deliverOrderNotifications(other.id);
  assert.ok(f.rows.has(`orderBooks/development/orders/${other.id}`));
  assert.equal(
    f.rows.get(
      `orderBooks/development/orders/${other.id}/notifications/created`,
    )?.state,
    "unknown",
  );
});

test("online checkout stays silent until verified payment, then queues one paid owner copy", async () => {
  const f = fixture();
  process.env.OWNER_NOTIFICATION_EMAILS = "owner@example.com";
  try {
    const order = await f.creation.createOrder(f.input, randomUUID(), "test");
    assert.equal(
      [...f.rows.keys()].some((k) => k.startsWith("mailJobs/")),
      false,
    );
    assert.equal(
      f.rows.has(
        `orderBooks/development/orders/${order.id}/notifications/created`,
      ),
      false,
    );
    // Old pending creation notices must also stay silent after this deployment.
    f.rows.set(
      `orderBooks/development/orders/${order.id}/notifications/created`,
      { state: "pending" },
    );
    let sent = 0;
    const { deliverOrderNotifications } = serverModule<
      typeof import("../../src/lib/server/orders/notifications.ts")
    >("src/lib/server/orders/notifications.ts", {
      [resolve("src/lib/server/firestore.ts")]: {
        firebaseAdminDatabase: () => f.db,
      },
      [resolve("src/lib/server/mail/jobs.ts")]: {
        deliverMailJobs: async () => {},
      },
      [resolve("src/lib/server/mail/smtp.ts")]: {
        MailError: class extends Error {},
        sendMail: async () => {
          sent++;
        },
      },
    });
    process.env.ORDER_EMAIL_ENABLED = "true";
    await deliverOrderNotifications(order.id);
    assert.equal(sent, 0);
    await f.payment.ensureInvoice(order);
    await f.payment.applyPayment(success(order), "webhook");
    await f.payment.applyPayment(success(order), "webhook");
    const jobs = [...f.rows.entries()].filter(([k]) =>
      k.startsWith("mailJobs/"),
    );
    assert.equal(jobs.length, 1);
    assert.equal(jobs[0]?.[1]?.paid, true);
    await deliverOrderNotifications(order.id);
    await deliverOrderNotifications(order.id);
    assert.equal(sent, 1);
  } finally {
    delete process.env.OWNER_NOTIFICATION_EMAILS;
  }
});

function unpaidRow(
  totalMinor: number,
  overrides: Record<string, unknown> = {},
) {
  return {
    status: "new",
    totalMinor,
    inventoryState: "consumed",
    payment: { method: "iban", status: "pending" },
    ...overrides,
  };
}
function restock(f: ReturnType<typeof fixture>, quantity: number) {
  const path = `${catalogCollections.caviar.records}/premium`;
  const record = f.rows.get(path)! as unknown as typeof f.record;
  record.data.stock[f.pack.id] = {
    quantity,
    reserved: 0,
    batches: [{ code: "TEST", expiresOn: "2099-12-31", quantity }],
  };
  f.rows.set(path, record as unknown as Record<string, unknown>);
}
const unpaidRefusal = (detail: "outstanding" | "contact") => (error: unknown) =>
  (error as { code?: string; detail?: string }).code === "UNPAID" &&
  (error as { detail?: string }).detail === detail;

test("unpaid orders stop at the shop-wide limit while card checkout stays open", async () => {
  const f = fixture();
  const books = "orderBooks/development/orders";
  for (let i = 0; i < 14; i++) f.rows.set(`${books}/held-${i}`, unpaidRow(100));
  // Neither holds stock any more, so neither counts.
  f.rows.set(`${books}/cancelled`, unpaidRow(100, { status: "cancelled" }));
  f.rows.set(
    `${books}/paid`,
    unpaidRow(100, { payment: { method: "iban", status: "paid" } }),
  );
  const transfer = {
    ...f.input,
    contact: { ...f.input.contact, payment: "transfer" as const },
  };
  const fifteenth = await f.creation.createOrder(transfer, randomUUID(), "t");
  assert.equal(fifteenth.inventoryState, "consumed");

  const before = structuredClone(
    (
      f.rows.get(
        `${catalogCollections.caviar.records}/premium`,
      ) as unknown as typeof f.record
    ).data.stock[f.pack.id],
  );
  const orders = [...f.rows.keys()].filter((key) =>
    key.startsWith(books),
  ).length;
  await assert.rejects(
    f.creation.createOrder(
      {
        ...transfer,
        contact: {
          ...transfer.contact,
          email: "other@example.com",
          phone: "+380991230000",
          payment: "invoice",
        },
      },
      randomUUID(),
      "t",
    ),
    unpaidRefusal("outstanding"),
  );
  // The refusal touched nothing: no order, no stock movement.
  assert.equal(
    [...f.rows.keys()].filter((key) => key.startsWith(books)).length,
    orders,
  );
  assert.deepEqual(
    (
      f.rows.get(
        `${catalogCollections.caviar.records}/premium`,
      ) as unknown as typeof f.record
    ).data.stock[f.pack.id],
    before,
  );

  const card = await f.creation.createOrder(f.input, randomUUID(), "t");
  assert.equal(card.inventoryState, "reserved");
});

test("the shop-wide limit also caps the combined value of unpaid orders", async () => {
  const f = fixture();
  f.rows.set(
    "orderBooks/development/orders/large",
    unpaidRow(29_995_000, { status: "processing" }),
  );
  await assert.rejects(
    f.creation.createOrder(
      { ...f.input, contact: { ...f.input.contact, payment: "transfer" } },
      randomUUID(),
      "t",
    ),
    unpaidRefusal("outstanding"),
  );
});

test("one mailbox or one phone gets three unpaid orders a day, however the address is spelled", async () => {
  const f = fixture();
  restock(f, 10);
  const transfer = (email: string, phone = f.input.contact.phone) =>
    f.creation.createOrder(
      {
        ...f.input,
        contact: { ...f.input.contact, payment: "transfer", email, phone },
      },
      randomUUID(),
      "t",
    );
  await transfer("Anna.K+1@gmail.com");
  await transfer("annak+2@googlemail.com");
  await transfer("ANNAK@gmail.com");
  await assert.rejects(
    transfer("a.n.n.a.k@gmail.com", "+380991230001"),
    unpaidRefusal("contact"),
  );
  // A fresh mailbox on a phone that is already used up is refused too.
  await assert.rejects(transfer("fresh@example.com"), unpaidRefusal("contact"));
  await transfer("fresh@example.com", "+380991230002");
  // Card checkout for the same person is not counted against them.
  const card = await f.creation.createOrder(
    {
      ...f.input,
      contact: { ...f.input.contact, email: "annak@gmail.com" },
    },
    randomUUID(),
    "t",
  );
  assert.equal(card.payment.method, "online");
});

test("an accepted unpaid order replays through its idempotency key even after the limits fill", async () => {
  const f = fixture();
  const key = randomUUID();
  const transfer = {
    ...f.input,
    contact: { ...f.input.contact, payment: "transfer" as const },
  };
  const order = await f.creation.createOrder(transfer, key, "t");
  for (let i = 0; i < 15; i++)
    f.rows.set(`orderBooks/development/orders/held-${i}`, unpaidRow(100));
  assert.equal((await f.creation.createOrder(transfer, key, "t")).id, order.id);
});

test("cancelling an order suppresses its queued letter instead of mailing it later", async () => {
  const f = fixture();
  process.env.ORDER_EMAIL_ENABLED = "true";
  const transfer = {
    ...f.input,
    contact: { ...f.input.contact, payment: "transfer" as const },
  };
  const order = await f.creation.createOrder(transfer, randomUUID(), "t");
  const path = `orderBooks/development/orders/${order.id}`;
  // The letter failed once and is waiting for the daily sweep, which is exactly
  // the window in which staff cancel an order nobody paid for.
  f.rows.set(`${path}/notifications/created`, {
    state: "failed",
    at: Date.now() - 120000,
    attempts: 1,
    lastAttemptAt: Date.now() - 120000,
  });
  f.rows.set(path, { ...f.rows.get(path), status: "cancelled" });

  let sent = 0;
  const { deliverOrderNotifications } = serverModule<
    typeof import("../../src/lib/server/orders/notifications.ts")
  >("src/lib/server/orders/notifications.ts", {
    [resolve("src/lib/server/firestore.ts")]: {
      firebaseAdminDatabase: () => f.db,
    },
    [resolve("src/lib/server/mail/smtp.ts")]: {
      MailError: class extends Error {},
      sendMail: async () => {
        sent++;
        return {};
      },
    },
  });
  await deliverOrderNotifications(order.id);
  await deliverOrderNotifications(order.id);

  assert.equal(sent, 0, "a cancelled order must not be asked to pay");
  assert.equal(
    f.rows.get(`${path}/notifications/created`)?.state,
    "suppressed",
    "a skipped letter would stay 'failed' and be swept again every day",
  );
  assert.equal(
    (f.rows.get(path) as unknown as Order).mail?.created,
    "suppressed",
  );
});

test("a live order still gets its letter after the cancellation guard", async () => {
  const f = fixture();
  process.env.ORDER_EMAIL_ENABLED = "true";
  const order = await f.creation.createOrder(
    { ...f.input, contact: { ...f.input.contact, payment: "transfer" } },
    randomUUID(),
    "t",
  );
  let sent = 0;
  const { deliverOrderNotifications } = serverModule<
    typeof import("../../src/lib/server/orders/notifications.ts")
  >("src/lib/server/orders/notifications.ts", {
    [resolve("src/lib/server/firestore.ts")]: {
      firebaseAdminDatabase: () => f.db,
    },
    [resolve("src/lib/server/mail/smtp.ts")]: {
      MailError: class extends Error {},
      sendMail: async () => {
        sent++;
        return {};
      },
    },
  });
  await deliverOrderNotifications(order.id);
  assert.equal(sent, 1);
  assert.equal(
    f.rows.get(
      `orderBooks/development/orders/${order.id}/notifications/created`,
    )?.state,
    "accepted",
  );
});

test("an order whose product record vanished still cancels, and says the stock was not returned", async () => {
  const f = fixture();
  const order = await f.creation.createOrder(
    { ...f.input, contact: { ...f.input.contact, payment: "transfer" } },
    randomUUID(),
    "test",
  );
  const path = `orderBooks/development/orders/${order.id}`;
  f.rows.set(path, { ...f.rows.get(path), status: "processing" });
  // Deleted straight from the console: the app itself refuses to delete a
  // product an order references, so this state only ever arrives out of band.
  f.rows.delete(`${catalogCollections.caviar.records}/premium`);

  const { cancelOrder } = serverModule<
    typeof import("../../src/lib/server/orders/cancel.ts")
  >("src/lib/server/orders/cancel.ts", {
    [resolve("src/lib/server/firestore.ts")]: {
      firebaseAdminDatabase: () => f.db,
    },
  });
  const result = await cancelOrder(order.id, 1, { uid: "test-staff" });

  assert.ok(
    "changed" in result && result.changed,
    "throwing here left the order uncancellable forever",
  );
  const stored = f.rows.get(path) as unknown as Order;
  assert.equal(stored.status, "cancelled");
  assert.equal(
    stored.inventoryState,
    "consumed",
    "nothing was put back, so the order must not claim released stock",
  );
  assert.equal(stored.cancellation?.stockReturnRequired, true);
});

test("a cancellation that cannot restore the stock writes nothing to the catalogue", async () => {
  const f = fixture();
  const order = await f.creation.createOrder(
    { ...f.input, contact: { ...f.input.contact, payment: "transfer" } },
    randomUUID(),
    "test",
  );
  const orderPath = `orderBooks/development/orders/${order.id}`;
  f.rows.set(orderPath, { ...f.rows.get(orderPath), status: "processing" });
  const recordPath = `${catalogCollections.caviar.records}/premium`;
  // The pack the order was sold from is gone, so its quantity cannot be put
  // back. Restoration is all-or-nothing, so the record must be left alone.
  const damaged = structuredClone(f.rows.get(recordPath)) as typeof f.record;
  delete damaged.data.stock[f.pack.id];
  f.rows.set(recordPath, damaged as never);
  const revisionBefore = damaged.revision;

  const { cancelOrder } = serverModule<
    typeof import("../../src/lib/server/orders/cancel.ts")
  >("src/lib/server/orders/cancel.ts", {
    [resolve("src/lib/server/firestore.ts")]: {
      firebaseAdminDatabase: () => f.db,
    },
  });
  const result = await cancelOrder(order.id, 1, { uid: "test-staff" });

  assert.ok("changed" in result && result.changed);
  const stored = f.rows.get(orderPath) as unknown as Order;
  assert.equal(stored.cancellation?.stockReturnRequired, true);
  assert.equal(stored.inventoryState, "consumed");
  assert.equal(
    (f.rows.get(recordPath) as unknown as typeof f.record).revision,
    revisionBefore,
    "a half-restored catalogue write would bump the revision",
  );
});

// The chat speaks only in production; Telegram is recorded, the rest is real.
function unpaidFollowUp(
  f: ReturnType<typeof fixture>,
  status: () => MonoInvoice,
) {
  for (const [key, value] of [...f.rows])
    if (key.startsWith("orderBooks/development/"))
      f.rows.set(key.replace("/development/", "/production/"), value);
  const monoPath = resolve("src/lib/server/payments/mono.ts");
  const mocks = {
    ...f.mocks,
    [monoPath]: {
      ...f.mocks[monoPath],
      monoInvoiceStatus: async () => status(),
    },
  };
  const environment = { ...process.env };
  Object.assign(process.env, {
    APP_ENV: "production",
    SITE_URL: "https://caviar.net.ua",
    CRON_SECRET: "s".repeat(40),
    TELEGRAM_BOT_TOKEN: "test-token",
    TELEGRAM_CHAT_ID: "-100123",
    TELEGRAM_TOPIC_ERROR: "3",
  });
  const sent: { text: string; topic?: number }[] = [];
  const guard = globalThis.fetch;
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    sent.push({ text: body.text, topic: body.message_thread_id });
    return { ok: true } as Response;
  }) as unknown as typeof fetch;
  return {
    sent,
    row: (id: string) => f.rows.get(`orderBooks/production/orders/${id}`)!,
    route: serverModule<
      typeof import("../../src/app/api/internal/payments/route.ts")
    >("src/app/api/internal/payments/route.ts", mocks),
    unpaid: serverModule<
      typeof import("../../src/lib/server/checkout/unpaid.ts")
    >("src/lib/server/checkout/unpaid.ts", mocks),
    restore: () => {
      globalThis.fetch = guard;
      for (const key of Object.keys(process.env))
        if (!(key in environment)) delete process.env[key];
      Object.assign(process.env, environment);
    },
  };
}

test("an abandoned card order frees its stock, then reaches Errors once, an hour after checkout", async () => {
  const f = fixture();
  const order = await f.creation.createOrder(f.input, randomUUID(), "test");
  await f.payment.ensureInvoice(order);
  let invoice = success(order, "created");
  const run = unpaidFollowUp(f, () => invoice);
  const call = (authorization?: string) =>
    run.route.GET(
      new Request("https://caviar.net.ua/api/internal/payments", {
        ...(authorization && { headers: { authorization } }),
      }),
    );
  const scheduled = async () =>
    (await call(`Bearer ${process.env.CRON_SECRET}`)).json();
  try {
    assert.equal((await call()).status, 401);
    assert.deepEqual(await scheduled(), {
      checked: 0,
      unavailable: 0,
      announced: 0,
    });

    run.row(order.id).createdAt = Date.now() - 20 * 60_000;
    invoice = success(order, "expired");
    assert.deepEqual(await scheduled(), {
      checked: 1,
      unavailable: 0,
      announced: 0,
    });
    assert.equal(run.row(order.id).inventoryState, "released");
    assert.equal(
      (run.row(order.id).payment as Order["payment"]).status,
      "failed",
    );
    assert.equal(run.sent.length, 0);

    run.row(order.id).createdAt = Date.now() - 61 * 60_000;
    assert.equal((await scheduled()).announced, 1);
    assert.equal((await scheduled()).announced, 0);
    assert.equal(run.sent.length, 1);

    const [{ text, topic }] = run.sent as [{ text: string; topic?: number }];
    assert.equal(topic, 3);
    assert.ok(text.startsWith(`⚠️ НЕ ОПЛАЧЕНО · ${order.number}\n`), text);
    assert.match(text, /гроші не надходили/);
    assert.match(
      text,
      /<b>Спосіб оплати:<\/b> КАРТКОЮ ОНЛАЙН — ОПЛАТА НЕ ПРОЙШЛА/,
    );
    assert.match(
      text,
      /Термін дії рахунку mono минув \(15 хв\)\. Оплату не підтверджено\./,
    );
    assert.match(text, /\+380991234567/);
    assert.match(text, /test@example\.com/);
    assert.match(text, /<b>Товари:<\/b> .+ × 1: 100 грн/);
    const link = text.indexOf(`https://caviar.net.ua/admin/orders/${order.id}`);
    assert.ok(link > 0 && link < text.indexOf("<b>Товари:"), text);
    assert.doesNotMatch(text, /Стан оплати|Карткою онлайн/);
  } finally {
    run.restore();
  }
});

test("a declined card names the bank's reason and points to the buyer's later paid order", async () => {
  const f = fixture();
  const declined = await f.creation.createOrder(f.input, randomUUID(), "test");
  await f.payment.ensureInvoice(declined);
  await f.payment.applyPayment(
    { ...success(declined, "failure"), errCode: "59" },
    "webhook",
  );
  const retried = await f.creation.createOrder(f.input, randomUUID(), "test");
  await f.payment.ensureInvoice(retried);
  await f.payment.applyPayment(success(retried), "webhook");
  const run = unpaidFollowUp(f, () => success(declined, "failure"));
  try {
    run.row(declined.id).createdAt = Date.now() - 2 * 3_600_000;
    run.sent.length = 0;
    assert.equal(await run.unpaid.announceUnpaidOrders(), 1);
    assert.equal(run.sent.length, 1);
    const { text } = run.sent[0]!;
    assert.match(text, /Недостатньо коштів на картці \(код 59\)/);
    assert.match(
      text,
      new RegExp(
        `<b>Наступне замовлення покупця:</b> ${retried.number} · Карткою онлайн, оплачено`,
      ),
    );
    run.row(retried.id).createdAt = Date.now() - 2 * 3_600_000;
    assert.equal(await run.unpaid.announceUnpaidOrders(), 0);
  } finally {
    run.restore();
  }
});

test("a cancelled order and an unconfigured chat stay silent", async () => {
  const f = fixture();
  const order = await f.creation.createOrder(f.input, randomUUID(), "test");
  await f.payment.ensureInvoice(order);
  await f.payment.applyPayment(success(order, "expired"), "scheduled");
  const run = unpaidFollowUp(f, () => success(order, "expired"));
  try {
    run.row(order.id).createdAt = Date.now() - 2 * 3_600_000;
    run.row(order.id).status = "cancelled";
    assert.equal(await run.unpaid.announceUnpaidOrders(), 0);
    run.row(order.id).status = "processing";
    delete process.env.TELEGRAM_BOT_TOKEN;
    assert.equal(await run.unpaid.announceUnpaidOrders(), 0);
    assert.equal(
      f.rows.has(`orderBooks/production/orders/${order.id}/alerts/unpaid`),
      false,
    );
    process.env.TELEGRAM_BOT_TOKEN = "test-token";
    assert.equal(await run.unpaid.announceUnpaidOrders(), 1);
    assert.equal(run.sent.length, 1);
  } finally {
    run.restore();
  }
});

test("a stuck invoice between nightly runs stays in the log, not the chat", async (t) => {
  const f = fixture();
  const order = await f.creation.createOrder(f.input, randomUUID(), "test");
  await f.payment.ensureInvoice(order);
  const run = unpaidFollowUp(f, () => {
    throw new Error("mono unavailable");
  });
  const warnings = t.mock.method(console, "warn", () => {});
  try {
    run.row(order.id).createdAt = Date.now() - 20 * 60_000;
    const response = await run.route.GET(
      new Request("https://caviar.net.ua/api/internal/payments", {
        headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
      }),
    );
    assert.deepEqual(await response.json(), {
      checked: 0,
      unavailable: 1,
      announced: 0,
    });
    assert.ok(
      warnings.mock.calls.some((call) =>
        String(call.arguments[0]).includes("reconcile.unavailable"),
      ),
    );
    await new Promise((settle) => setTimeout(settle, 10));
    assert.equal(run.sent.length, 0);
  } finally {
    run.restore();
  }
});

test("a repeated checkout returns the first order, dated before the repeat began", async () => {
  const f = fixture();
  const key = randomUUID();
  const order = await f.creation.createOrder(f.input, key, "test");
  await new Promise((settle) => setTimeout(settle, 5));
  const started = Date.now();
  const repeat = await f.creation.createOrder(f.input, key, "test");
  assert.equal(repeat.id, order.id);
  assert.ok(repeat.createdAt < started);
  const fresh = Date.now();
  const another = await f.creation.createOrder(f.input, randomUUID(), "test");
  assert.ok(another.createdAt >= fresh);
});

for (const [enabled, now, profile] of [
  [false, "2026-12-20T10:00:00Z", "max"],
  [true, "2026-12-20T10:00:00Z", "max"],
  [true, "2027-01-14T22:00:00Z", "max"],
] as const) {
  test(
    "ordinary catalogue refresh without a published campaign, promo flag " +
      enabled +
      " at " +
      now,
    async (t) => {
      t.mock.timers.enable({ apis: ["Date"], now: Date.parse(now) });
      const previous = process.env;
      process.env = { ...previous, PROMO_SETS_ENABLED: String(enabled) };
      t.after(() => {
        process.env = previous;
      });
      const f = fixture();
      const first = await f.creation.createOrder(f.input, randomUUID(), "test");
      assert.deepEqual(f.stale, []);
      const last = await f.creation.createOrder(f.input, randomUUID(), "test");
      assert.deepEqual(f.stale, [["store-catalog-caviar", profile]]);
      await f.payment.ensureInvoice(first);
      await f.payment.applyPayment(success(first), "webhook");
      assert.equal(f.stale.length, 1);
      await f.payment.ensureInvoice(last);
      await f.payment.applyPayment(success(last, "expired"), "scheduled");
      assert.deepEqual(f.stale, [
        ["store-catalog-caviar", profile],
        ["store-catalog-caviar", profile],
      ]);
    },
  );
}

test("only the step between in stock and sold out counts as an availability change", () => {
  const stock = (quantity: number | null, reserved: number) => ({
    quantity,
    reserved,
    batches: [],
  });
  assert.equal(availabilityChanged(stock(5, 0), stock(5, 4)), false);
  assert.equal(availabilityChanged(stock(5, 4), stock(5, 5)), true);
  assert.equal(availabilityChanged(stock(5, 5), stock(5, 4)), true);
  assert.equal(availabilityChanged(stock(null, 0), stock(null, 3)), false);
});

test("a courier order keeps the selected avenue and both notes across checkout retries", async (t) => {
  const f = fixture();
  const mocks: Record<string, unknown> = { ...f.mocks };
  delete mocks[resolve("src/lib/server/delivery/nova-poshta.ts")];
  const previous = process.env.NOVA_POSHTA_API_KEY;
  process.env.NOVA_POSHTA_API_KEY = "test-only";
  t.after(() => {
    if (previous === undefined) delete process.env.NOVA_POSHTA_API_KEY;
    else process.env.NOVA_POSHTA_API_KEY = previous;
  });
  const cityRef = randomUUID(),
    streetRef = randomUUID();
  t.mock.method(globalThis, "fetch", async (_: string, init: RequestInit) => {
    const { calledMethod } = JSON.parse(String(init.body));
    return Response.json({
      success: true,
      data:
        calledMethod === "getCities"
          ? [{ Ref: cityRef, Description: "Львів" }]
          : [
              {
                Ref: randomUUID(),
                Description: "Шевченка",
                StreetsType: "вул.",
              },
              {
                Ref: streetRef,
                Description: "Шевченка",
                StreetsType: "просп.",
              },
            ],
    });
  });
  const { deliveryOptions } = serverModule<
    typeof import("../../src/lib/server/delivery/nova-poshta.ts")
  >("src/lib/server/delivery/nova-poshta.ts", mocks);
  const { createOrder } = serverModule<
    typeof import("../../src/lib/server/checkout/create-order.ts")
  >("src/lib/server/checkout/create-order.ts", mocks);
  const [city] = await deliveryOptions("cities", "Львів");
  const [avenue] = await deliveryOptions(
    "streets",
    "просп. Шевченка",
    city!.ref,
  );
  const input = {
    ...f.input,
    contact: {
      ...f.input.contact,
      city: city!.label,
      cityRef: city!.ref,
      delivery: "courier" as const,
      street: avenue!.street,
      streetRef: avenue!.ref,
      address: avenue!.label,
      house: "12-А",
      apartment: "7",
      courierComment: "Ring",
      comment: "Test order",
      payment: "transfer" as const,
    },
  };
  const key = randomUUID();
  const order = await createOrder(input, key, "test");
  const duplicate = await createOrder(input, key, "test");
  assert.equal(duplicate.id, order.id);
  assert.ok("replayed" in duplicate && duplicate.replayed);
  assert.equal(order.delivery?.destination, "просп. Шевченка, 12-А, кв. 7");
  assert.equal(order.delivery?.streetRef, streetRef);
  assert.equal(order.delivery?.courierComment, "Ring");
  assert.equal(order.delivery?.comment, "Test order");
  assert.equal(order.inventoryState, "consumed");
  assert.equal(order.payment.status, "pending");
  assert.equal(f.invoices(), 0);
});
