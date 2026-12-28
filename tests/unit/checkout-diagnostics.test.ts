import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import test, { type TestContext } from "node:test";
import { memoryFirestore } from "../helpers/firestore.ts";
import { checkout, fixture } from "../helpers/promo-checkout.ts";
import { serverModule } from "../helpers/server-module.ts";
import {
  MailError,
  sendMail,
  type MailTransport,
} from "../../src/lib/server/mail/smtp.ts";

function warnings(t: TestContext) {
  const lines: string[] = [];
  t.mock.method(console, "warn", (line: string) => lines.push(line));
  return () =>
    lines
      .filter((line) => line.startsWith("[commerce] "))
      .map((line) => JSON.parse(line.slice(11)));
}

test("checkout logs the original refusal once without exposing the basket or request key", async (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: Date.parse("2027-01-14T21:59:59Z"),
  });
  const f = fixture(),
    post = checkout(f),
    logs = warnings(t);
  const data = f.input([f.loose]),
    key = randomUUID();
  assert.equal((await post(data, key)).status, 201);
  assert.equal(logs().length, 0);
  const conflict = await post({ ...data, expectedTotalMinor: 1 }, key);
  assert.equal(conflict.status, 409);
  assert.equal((await conflict.json()).code, "REQUEST_CONFLICT");
  for (const changed of [
    { ...data, expectedSubtotalMinor: 1 },
    { ...data, expectedTotalMinor: 1 },
    f.input([{ ...f.set("christmas"), priceMinor: 1 }]),
    f.input([{ ...f.set("christmas"), version: "old" }]),
  ]) {
    const response = await post(changed);
    assert.equal(response.status, 409);
    assert.equal((await response.json()).code, "CART_UNAVAILABLE");
  }
  f.stock().reserved = 100;
  assert.equal((await post(data)).status, 409);
  f.rowsBySet[0]!.published = false;
  assert.equal((await post(f.input())).status, 409);
  assert.deepEqual(
    logs().map((x) => x.reason),
    [
      "idempotency",
      "subtotal_changed",
      "total_changed",
      "set_price_changed",
      "set_changed",
      "stock",
      "set_unavailable",
    ],
  );
  assert.ok(logs().every((x) => x.event === "checkout.conflict"));
  assert.doesNotMatch(
    JSON.stringify(logs()),
    new RegExp(key + "|sterlet|christmas|example|38099"),
  );
  assert.equal(f.alerts.length, 0);
});

test("directory 503 logs the failed stage, never the query or the exception text", async (t) => {
  process.env.NOVA_POSHTA_API_KEY = "test-only";
  const logs = warnings(t);
  const { GET } = serverModule<
    typeof import("../../src/app/api/delivery/route.ts")
  >("src/app/api/delivery/route.ts", {
    "next/cache": { unstable_cache: (fn: unknown) => fn },
    "node:timers/promises": { setTimeout: async () => {} },
    [resolve("src/lib/server/firestore.ts")]: {
      firebaseAdminDatabase: () => ({
        ...memoryFirestore().db,
        runTransaction: async () => {
          throw Object.assign(new Error("sensitive"), { code: 10 });
        },
      }),
    },
  });
  const results = [
    Response.json({ success: true, data: [] }),
    Response.json({
      success: true,
      data: [{ Ref: randomUUID(), Description: "sensitive" }],
    }),
    ...Array.from({ length: 3 }, () =>
      Response.json({ success: false, errorCodes: ["20000401501"] }),
    ),
    new Response(null, { status: 429, headers: { "retry-after": "10" } }),
    new DOMException("sensitive", "TimeoutError"),
  ];
  t.mock.method(globalThis, "fetch", async () => {
    const next = results.shift();
    if (next instanceof Response) return next;
    throw next;
  });
  const get = () =>
    GET(new Request("http://localhost/api/delivery?kind=cities&q=sensitive"));
  assert.equal((await get()).status, 200);
  assert.equal(logs().length, 0);
  for (let i = 0; i < 4; i++) {
    const response = await get();
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { code: "DELIVERY_UNAVAILABLE" });
  }
  assert.deepEqual(
    logs().map((x) => [x.method, x.reason]),
    [
      ["cache", "storage"],
      ["getCities", "carrier_limit"],
      ["getCities", "http_429"],
      ["getCities", "timeout"],
    ],
  );
  assert.equal(logs()[0].firestoreCode, 10);
  assert.equal(logs()[1].retried, true);
  assert.equal(logs()[1].providerCode, "NP-20000401501");
  assert.equal(logs()[2].providerStatus, 429);
  assert.equal(logs()[2].retried, false);
  assert.equal(results.length, 0);
  assert.ok(logs().every((x) => x.event === "delivery.search_unavailable"));
  assert.doesNotMatch(JSON.stringify(logs()), /sensitive|test-only/);
});

test("paid mail logs SMTP codes without the recipient, command arguments or reply text", async (t) => {
  const f = fixture(),
    logs = warnings(t);
  const order = await f.create(f.input([f.loose]));
  const path = "orderBooks/development/orders/" + order.id;
  f.rows.set(path, { ...order, payment: { ...order.payment, status: "paid" } });
  f.rows.set(path + "/notifications/paid", { state: "pending", attempts: 2 });
  Object.assign(process.env, {
    ORDER_EMAIL_ENABLED: "true",
    MAIL_FROM: "from@example.com",
    SMTP_USER: "from@example.com",
  });
  const { deliverCustomerNotifications } = serverModule<
    typeof import("../../src/lib/server/orders/notifications.ts")
  >("src/lib/server/orders/notifications.ts", f.mocks);
  const transport = {
    sendMail: async () => {
      throw Object.assign(new Error("sensitive"), {
        command: "RCPT TO:<sensitive@example.com>",
        code: "EENVELOPE",
        responseCode: 550,
        response: "550 5.1.1 sensitive@example.com",
      });
    },
  } as unknown as MailTransport;
  await deliverCustomerNotifications(order.id, transport);
  await deliverCustomerNotifications(order.id, transport);
  assert.equal(logs().length, 1);
  const [log] = logs();
  assert.equal(log.event, "mail.unaccepted");
  assert.equal(log.order, order.id);
  assert.equal(log.kind, "paid");
  assert.equal(log.state, "failed");
  assert.equal(log.smtpStage, "RCPT TO");
  assert.equal(log.smtpCode, "EENVELOPE");
  assert.equal(log.smtpStatus, 550);
  assert.equal(log.smtpEnhanced, "5.1.1");
  assert.doesNotMatch(JSON.stringify(log), /sensitive|example|@/);
  assert.equal(f.rows.get(path + "/notifications/paid")?.attempts, 3);
});

test("SMTP disconnect after DATA stays ambiguous and drops arbitrary transport fields", async () => {
  const transport = {
    sendMail: async () => {
      throw Object.assign(new Error("sensitive"), {
        command: "DATA",
        code: "sensitive",
        response: "sensitive",
        responseCode: 123456789,
      });
    },
  } as unknown as MailTransport;
  await assert.rejects(
    sendMail(
      "test@example.com",
      { subject: "test", text: "test", html: "test" },
      "test",
      {
        purpose: "order",
        transport,
        env: {
          ORDER_EMAIL_ENABLED: "true",
          MAIL_FROM: "from@example.com",
          SMTP_USER: "from@example.com",
        },
      },
    ),
    (error: unknown) => {
      assert.ok(error instanceof MailError && error.uncertain);
      assert.deepEqual(error.diagnostics, { smtpStage: "DATA" });
      assert.doesNotMatch(JSON.stringify(error), /sensitive|123456789/);
      return true;
    },
  );
});
