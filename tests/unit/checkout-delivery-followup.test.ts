import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { type TestContext } from "node:test";
import { memoryFirestore } from "../helpers/firestore.ts";
import { serverModule } from "../helpers/server-module.ts";
import { contactLookupTerms } from "../../src/domain/customer-directory.ts";
import type { TopicMessage } from "../../src/lib/server/notify/telegram.ts";
import type { IncidentInput } from "../../src/lib/server/checkout/delivery-incident.ts";

const start = Date.UTC(2026, 11, 12, 10, 20);
function fixture(
  t: TestContext,
  database?: unknown,
  immediatePublishTimeout = false,
) {
  const memory = memoryFirestore();
  const writes: { id: string; dueAt: number }[] = [];
  const messages: (TopicMessage & { topic: string | undefined })[] = [];
  const logs: { event: string; fields: Record<string, unknown> }[] = [];
  let queueFailure: Error | undefined;
  let confirmationUnavailable = false;
  let queueStalled = false;
  let storageDelay = 0;
  let databaseUnavailable = false;
  let delivery: { state: string; afterSeconds?: number } = { state: "sent" };
  let clock = start;
  t.mock.method(Date, "now", () => clock);
  const environment = {
    APP_ENV: "development",
    CRON_SECRET: "test-only-secret-never-used-outside-this-fixture",
    CHECKOUT_DELIVERY_FOLLOWUP_ENABLED: "true",
    TELEGRAM_TOPIC_ERROR: "123",
    TELEGRAM_TOPIC_ORDER: "456",
  };
  for (const [key, val] of Object.entries(environment)) {
    const previous = process.env[key];
    process.env[key] = val;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
  const mocks = {
    ...(immediatePublishTimeout && {
      "node:timers/promises": { setTimeout: async () => {} },
    }),
    "../firestore": {
      firebaseAdminDatabase: () => {
        if (databaseUnavailable) throw new Error("Unavailable");
        return (
          database ?? {
            ...memory.db,
            collection: (name: string) => {
              const collection = memory.db.collection(name);
              return {
                ...collection,
                doc: (id: string) => {
                  const doc = collection.doc(id);
                  return {
                    ...doc,
                    update: async (data: Record<string, unknown>) => {
                      if (data.queued === true && confirmationUnavailable)
                        throw new Error(
                          "Synthetic Firestore response with private details",
                        );
                      await doc.update(data);
                    },
                  };
                },
              };
            },
            runTransaction: async (
              run: Parameters<typeof memory.db.runTransaction>[0],
            ) => {
              if (storageDelay)
                await new Promise((resolve) =>
                  setTimeout(resolve, storageDelay),
                );
              return memory.db.runTransaction(run);
            },
          }
        );
      },
    },
    "./followup-queue": {
      enqueueFollowup: async (id: string, dueAt: number) => {
        writes.push({ id, dueAt });
        if (queueFailure) throw queueFailure;
        if (queueStalled) await new Promise(() => {});
      },
    },
    "../notify/telegram": {
      sendTopicMessage: async (
        topic: string | undefined,
        message: string | TopicMessage,
      ) => {
        messages.push({
          topic,
          ...(typeof message === "string"
            ? { text: message, entities: [] }
            : message),
        });
        if (!topic) return { state: "unrouted" };
        return typeof message === "string" ? { state: "sent" } : delivery;
      },
    },
    "../observability": {
      logCommerce: (
        _: string,
        event: string,
        fields: Record<string, unknown>,
      ) => logs.push({ event, fields }),
    },
    "../catalog/promo-sets": {
      cartPromoSets: async () => [
        { variantId: "promo-big-boss", name: "BIG BOSS" },
      ],
    },
    "../catalog/storefront": {
      storefrontCaviar: async () => {
        throw new Error("catalog unavailable");
      },
    },
  };
  const producer = serverModule<
    typeof import("../../src/lib/server/checkout/delivery-incident.ts")
  >("src/lib/server/checkout/delivery-incident.ts", mocks);
  const { checkDeliveryIncident: check } = serverModule<
    typeof import("../../src/lib/server/checkout/delivery-followup.ts")
  >("src/lib/server/checkout/delivery-followup.ts", mocks);
  const input: IncidentInput = {
    key: randomUUID(),
    locale: "en",
    totalMinor: 25000,
    items: [{ variantId: "test-pack", quantity: 2 }],
    contact: {
      name: "Test Contact",
      email: `fixture-${randomUUID()}@example.test`,
      phone:
        "+38000" + randomUUID().replace(/\D/g, "").padEnd(7, "0").slice(0, 7),
      city: "Тестове місто",
      delivery: "courier",
      payment: "online",
      address: "просп. Тестова",
      street: "Тестова",
      house: "1",
      apartment: "4",
      entrance: "2",
      floor: "3",
      courierComment: "Тестовий коментар",
      comment: "PRIVATE_UNUSED",
      consent: true,
    },
  };
  async function record(data = input) {
    return producer.recordDeliveryFailure(
      data,
      {
        method: "getStreet",
        name: "Error",
        message: "",
        reason: "timeout",
        retried: true,
      },
      clock,
    );
  }
  const row = (id: string) =>
    memory.rows.get("checkoutDeliveryIncidents/" + id)!;
  const due = start + producer.followupDelay;
  return {
    memory,
    writes,
    messages,
    managerMessages: () =>
      messages.filter((message) => message.entities.length > 0),
    logs,
    input,
    record,
    check,
    row,
    due,
    setTime: (value: number) => {
      clock = value;
    },
    stallQueue: () => {
      queueStalled = true;
    },
    delayStorage: (ms: number) => {
      storageDelay = ms;
    },
    failConfirmation: () => {
      confirmationUnavailable = true;
    },
    failQueue: (value: boolean) => {
      queueFailure = value
        ? Object.assign(
            new Error("Synthetic Vercel response with private details"),
            { name: "ForbiddenError" },
          )
        : undefined;
    },
    failDb: (value: boolean) => {
      databaseUnavailable = value;
    },
    setDelivery: (value: typeof delivery) => {
      delivery = value;
    },
  };
}

test("an outage schedules one 30-minute check from the first failure and one manager ticket in Errors across replays", async (t) => {
  const f = fixture(t);
  const id = await f.record();
  assert.match(id, /^NP-[\dA-F]{18}$/);
  assert.deepEqual(f.writes, [{ id, dueAt: f.due }]);
  f.setTime(start + 32000);
  await Promise.all([f.record({ ...f.input, key: randomUUID() }), f.record()]);
  const incident = f.row(id);
  assert.equal(incident.failures, 3);
  assert.equal(incident.lastAt, start + 32000);
  assert.equal(incident.dueAt, f.due);
  assert.equal((incident.expiresAt as Date).valueOf(), start + 7 * 86400_000);
  assert.doesNotMatch(
    JSON.stringify(incident),
    new RegExp(f.input.key + "|PRIVATE_UNUSED"),
  );
  assert.equal(f.writes.length, 1);
  f.setTime(f.due - 1);
  await assert.rejects(f.check(id), { seconds: 1 });
  assert.equal(f.messages.length, 1);
  assert.equal(f.messages[0]!.topic, "123");
  assert.match(
    f.messages[0]!.text,
    /Метод НП: getStreet\nПричина: таймаут\nАвтоматичний повтор: так/,
  );
  assert.match(
    f.messages[0]!.text,
    /Статус checkout: HTTP 503\nСтатус НП: відповіді немає\nКод НП: відсутній/,
  );
  assert.doesNotMatch(
    JSON.stringify([f.messages, f.logs]),
    /example.test|Тестова|380000000000/,
  );
  f.setTime(f.due);
  await Promise.allSettled([f.check(id), f.check(id)]);
  await f.check(id);
  assert.equal(f.row(id).state, "sent");
  assert.deepEqual(
    f.messages.map((m) => m.topic),
    ["123", "123"],
  );
  for (const value of [
    id,
    "EN",
    "не сформовано",
    "просп. Тестова, 1",
    "кв. 4",
    "під’їзд 2",
    "поверх 3",
    "Тестовий коментар",
    "test-pack × 2",
    "250",
    "7 днів",
  ])
    assert.ok(f.messages[1]!.text.includes(value), value);
});

test("the manager ticket makes contacts and order details bold, keeping long carts readable", async (t) => {
  const f = fixture(t);
  const input = {
    ...f.input,
    contact: {
      ...f.input.contact,
      name: "Test <Buyer> & shop",
      courierComment: "Door <4>\nRing twice",
    },
    items: Array.from({ length: 100 }, (_, index) => ({
      variantId: `pack-${index}-${"x".repeat(80)}`,
      quantity: 2,
    })),
  };
  const id = await f.record(input);
  f.setTime(f.due);
  await f.check(id);
  const { text, entities } = f.messages[1]!;
  const bold = entities.map(({ offset, length }) =>
    text.slice(offset, offset + length),
  );
  assert.ok(text.length <= 4096);
  assert.ok(bold.includes("Покупець: Test <Buyer> & shop"));
  assert.ok(bold.includes(`Телефон: ${input.contact.phone}`));
  assert.ok(bold.includes(`Email: ${input.contact.email}`));
  assert.ok(bold.includes("Коментар кур’єру: Door <4> Ring twice"));
  assert.ok(bold.includes("Оплата: Карткою онлайн"));
  assert.ok(bold.some((line) => line.startsWith("Сума у формі: ")));
  assert.ok(
    bold.some((line) => line.startsWith("• pack-0-") && line.endsWith(" × 2")),
  );
  assert.match(text, /\nЩе позицій: \d+\n\nПеревірте останні замовлення/);
  assert.match(text, /\nВидаліть це повідомлення протягом 7 днів\.$/);
  assert.ok(bold.every((line) => !line.includes("\n")));
});

test("a retry with corrected email, address and payment keeps one check with the latest form", async (t) => {
  const f = fixture(t);
  const id = await f.record();
  f.setTime(start + 32_000);
  assert.equal(
    await f.record({
      ...f.input,
      key: randomUUID(),
      contact: {
        ...f.input.contact,
        email: "corrected@example.test",
        house: "8",
        payment: "transfer",
      },
    }),
    id,
  );
  assert.deepEqual(f.writes, [{ id, dueAt: f.due }]);
  f.setTime(f.due);
  await f.check(id);
  assert.equal(f.messages.length, 2);
  assert.match(f.messages[1]!.text, /corrected@example\.test/);
  assert.match(f.messages[1]!.text, /Тестова, 8/);
  assert.match(f.messages[1]!.text, /Переказ за реквізитами/);
  assert.ok(!f.messages[1]!.text.includes(f.input.contact.email));
});

test("a checkout with a new key can start another follow-up after the previous order resolved", async (t) => {
  const f = fixture(t);
  const previous = await f.record();
  f.memory.rows.set(
    "orderBooks/development/orders/" + f.row(previous).orderId,
    {},
  );
  f.setTime(f.due);
  await f.check(previous);
  assert.equal(f.row(previous).state, "resolved");
  f.setTime(f.due + 15 * 60_000);
  assert.equal(await f.record(), previous);
  const next = await f.record({ ...f.input, key: randomUUID() });
  assert.notEqual(next, previous);
  assert.equal(f.row(next).state, "pending");
  f.setTime(f.due + 45 * 60_000);
  await f.check(next);
  assert.equal(f.row(next).state, "sent");
  assert.equal(f.managerMessages().length, 1);
});

test("daily cleanup removes only expired incident and group records, including when the feature is off", async (t) => {
  const f = fixture(t);
  const expiration = new Date(start + 7 * 86400_000);
  const id = await f.record();
  const { purgeExpiredDeliveryIncidents } = serverModule<
    typeof import("../../src/lib/server/checkout/delivery-retention.ts")
  >("src/lib/server/checkout/delivery-retention.ts", {
    "../firestore": { firebaseAdminDatabase: () => f.memory.db },
  });
  for (const collection of [
    "checkoutDeliveryIncidents",
    "checkoutDeliveryGroups",
  ]) {
    f.memory.rows.set(collection + "/future", {
      expiresAt: new Date(expiration.valueOf() + 1),
    });
    f.memory.rows.set(collection + "/undated", {});
  }
  f.memory.rows.set("orderBooks/development/orders/keep", {
    expiresAt: expiration,
  });
  process.env.CHECKOUT_DELIVERY_FOLLOWUP_ENABLED = "false";
  await purgeExpiredDeliveryIncidents(expiration.valueOf() - 1);
  assert.ok(f.row(id));
  await purgeExpiredDeliveryIncidents(expiration.valueOf());
  await purgeExpiredDeliveryIncidents(expiration.valueOf());
  assert.deepEqual([...f.memory.rows.keys()].sort(), [
    "checkoutDeliveryGroups/future",
    "checkoutDeliveryGroups/undated",
    "checkoutDeliveryIncidents/future",
    "checkoutDeliveryIncidents/undated",
    "orderBooks/development/orders/keep",
  ]);
});

test("the hosted test accepts only cron auth and its fixed synthetic checkout", async (t) => {
  fixture(t);
  const inputs: IncidentInput[] = [];
  const { GET, POST } = serverModule<
    typeof import("../../src/app/api/internal/checkout-delivery-test/route.ts")
  >("src/app/api/internal/checkout-delivery-test/route.ts", {
    "@/lib/server/checkout/delivery-incident": {
      followupEnabled: () =>
        process.env.CHECKOUT_DELIVERY_FOLLOWUP_ENABLED === "true",
      recordDeliveryFailure: async (input: IncidentInput) => {
        inputs.push(input);
        return "NP-TEST-1234567890ABCDEF12";
      },
    },
  });
  const auth = "Bearer " + process.env.CRON_SECRET;
  const post = (authorization: string) =>
    POST(
      new Request("https://example.test/api/internal/checkout-delivery-test", {
        method: "POST",
        headers: { authorization },
        body: JSON.stringify({ email: "ignored@example.test" }),
      }),
    );
  const flag = (authorization: string) =>
    GET(
      new Request("https://example.test/api/internal/checkout-delivery-test", {
        headers: { authorization },
      }),
    );
  assert.equal((await flag("Bearer wrong")).status, 401);
  assert.deepEqual(await (await flag(auth)).json(), { enabled: false });
  assert.equal((await post("Bearer wrong")).status, 401);
  assert.equal((await post(auth)).status, 404);
  process.env.APP_ENV = "production";
  process.env.CHECKOUT_DELIVERY_FOLLOWUP_ENABLED = "false";
  assert.equal((await post(auth)).status, 404);
  process.env.CHECKOUT_DELIVERY_FOLLOWUP_ENABLED = "true";
  const status = await flag(auth);
  assert.equal(status.headers.get("cache-control"), "no-store");
  assert.deepEqual(await status.json(), { enabled: true });
  assert.equal((await post(auth)).status, 202);
  assert.equal(inputs.length, 1);
  assert.equal(inputs[0]!.control, true);
  assert.equal(inputs[0]!.contact.email, "np-test@example.invalid");
});

test("exact, reloaded, parallel and partial orders all suppress the ticket", async (t) => {
  for (const mode of ["same key", "reloaded", "parallel", "partial"])
    await t.test(mode, async (t) => {
      const f = fixture(t);
      const id = await f.record();
      const customer = {
        ...f.input.contact,
        ...(mode === "partial" && { email: "changed@example.test" }),
      };
      const createdAt = start + (mode === "parallel" ? -32000 : 32000);
      f.memory.rows.set(
        "orderBooks/development/orders/" +
          (mode === "same key" ? f.row(id).orderId : randomUUID()),
        {
          createdAt,
          customer,
          lookupKeys: contactLookupTerms(customer),
          lines: f.input.items,
          payment: {
            method: mode === "reloaded" ? "iban" : "online",
            status: "pending",
          },
        },
      );
      f.setTime(f.due);
      await f.check(id);
      assert.equal(
        f.row(id).state,
        mode === "partial" ? "ambiguous" : "resolved",
      );
      assert.deepEqual(
        f.messages.map((m) => m.topic),
        ["123"],
      );
    });
});

test("storage and queue outages preserve technical diagnostics and recover on retry with the same queue key", async (t) => {
  const f = fixture(t);
  f.failDb(true);
  await f.record();
  assert.equal(f.writes.length, 0);
  assert.deepEqual(
    f.messages.map((m) => m.topic),
    ["123"],
  );
  assert.ok(f.logs.some((l) => l.fields.reason === "incident_write_failed"));
  f.failDb(false);
  f.failQueue(true);
  const id = await f.record();
  assert.equal(f.row(id).queued, false);
  assert.deepEqual(
    f.writes.map((w) => w.id),
    [id, id, id],
  );
  assert.deepEqual(
    f.logs.find((log) => log.fields.reason === "queue_unconfirmed")?.fields,
    {
      incident: id,
      reason: "queue_unconfirmed",
      stage: "queue_publish",
      cause: "forbidden",
    },
  );
  f.failQueue(false);
  await f.record();
  assert.deepEqual(f.writes.at(-1), { id, dueAt: f.due });
  assert.equal(f.row(id).queued, true);
  f.setTime(f.due);
  f.failDb(true);
  await assert.rejects(f.check(id));
  assert.equal(f.row(id).attempts, 0);
  f.failDb(false);
  await f.check(id);
  assert.equal(f.row(id).state, "sent");
});

test("a queue acceptance is preserved when Firestore cannot record confirmation", async (t) => {
  const f = fixture(t);
  f.failConfirmation();
  const id = await f.record();
  assert.deepEqual(
    f.writes.map((write) => write.id),
    [id],
  );
  assert.deepEqual(
    f.logs.find((log) => log.fields.reason === "queue_unconfirmed")?.fields,
    {
      incident: id,
      reason: "queue_unconfirmed",
      stage: "firestore_confirmation",
      cause: "firestore_error",
    },
  );
});

test("a stalled queue attempts publication three times and records an unconfirmed send", async (t) => {
  const f = fixture(t, undefined, true);
  f.stallQueue();
  const id = await f.record();
  assert.deepEqual(
    f.writes.map((write) => write.id),
    [id, id, id],
  );
  assert.equal(f.row(id).queued, false);
  assert.equal(f.row(id).publishLeaseUntil, 0);
  assert.ok(f.logs.some((log) => log.fields.reason === "queue_unconfirmed"));
});

test("a slow repeat across the former time bucket uses the canonical Errors ID", async (t) => {
  const f = fixture(t);
  const boundary = Date.UTC(2026, 11, 12, 12);
  f.setTime(boundary - 16_000);
  const id = await f.record();
  f.setTime(boundary + 16_000);
  f.delayStorage(1550);
  assert.equal(await f.record({ ...f.input, key: randomUUID() }), id);
  assert.deepEqual(
    f.messages.map((message) => message.topic),
    ["123"],
  );
  assert.ok(f.messages[0]!.text.includes(id));
});

test("uncertain delivery and missing route are terminal, rate limits recheck orders, stale and disabled tasks stop", async (t) => {
  for (const mode of [
    "unknown",
    "unrouted",
    "retry",
    "disabled",
    "expired",
    "sending",
  ])
    await t.test(mode, async (t) => {
      const f = fixture(t);
      const id = await f.record();
      f.setTime(mode === "expired" ? start + 7200_000 : f.due);
      if (mode === "disabled")
        process.env.CHECKOUT_DELIVERY_FOLLOWUP_ENABLED = "false";
      if (mode === "sending")
        Object.assign(f.row(id), {
          state: "sending",
          sendingAt: f.due - 61000,
        });
      if (mode === "unrouted") delete process.env.TELEGRAM_TOPIC_ERROR;
      f.setDelivery({ state: mode, afterSeconds: 60 });
      if (mode === "retry") {
        await assert.rejects(f.check(id), { seconds: 60 });
        f.memory.rows.set(
          "orderBooks/development/orders/" + f.row(id).orderId,
          {},
        );
        f.setTime(f.due + 60000);
      }
      await f.check(id);
      await f.check(id);
      assert.equal(
        f.row(id).state,
        mode === "retry" ? "resolved" : mode === "sending" ? "unknown" : mode,
      );
      assert.equal(
        f.managerMessages().length,
        ["retry", "unknown", "unrouted"].includes(mode) ? 1 : 0,
      );
    });
});

test(
  "Firestore emulator serializes overlapping tasks and finds a new-key order after reload",
  { skip: !process.env.FIRESTORE_EMULATOR_HOST },
  async (t) => {
    const host = process.env.FIRESTORE_EMULATOR_HOST!;
    assert.match(host, /^127\.0\.0\.1:\d+$/);
    const { Firestore } = await import("@google-cloud/firestore");
    const db = new Firestore({
      projectId: "demo-checkout-followup",
      host,
      ssl: false,
    });
    t.after(() => db.terminate());
    const f = fixture(t, db);
    const [id, duplicate] = await Promise.all([
      f.record(),
      f.record({ ...f.input, key: randomUUID() }),
    ]);
    assert.equal(id, duplicate);
    let row = await db.collection("checkoutDeliveryIncidents").doc(id).get();
    assert.equal(row.get("failures"), 2);
    assert.equal(row.get("expiresAt").toMillis(), start + 7 * 86400_000);
    const orders = db.collection("orderBooks/development/orders");
    const customer = {
      email: f.input.contact.email,
      phone: f.input.contact.phone,
    };
    const orderRef = orders.doc(randomUUID());
    await orderRef.set({
      customer,
      lookupKeys: contactLookupTerms(customer),
      createdAt: start + 32000,
      lines: f.input.items,
      payment: { method: "online", status: "pending" },
    });
    f.setTime(f.due);
    await f.check(id);
    row = await row.ref.get();
    assert.equal(row.get("state"), "resolved");
    assert.equal(f.managerMessages().length, 0);
    const second = {
      ...f.input,
      key: randomUUID(),
      contact: {
        ...f.input.contact,
        email: "second-" + randomUUID() + "@example.test",
        phone:
          "+38001" + randomUUID().replace(/\D/g, "").padEnd(7, "0").slice(0, 7),
        delivery: "branch" as const,
        address: "Тестове відділення",
      },
    };
    const secondId = await f.record(second);
    f.setTime(f.due + 30 * 60_000);
    await Promise.allSettled([f.check(secondId), f.check(secondId)]);
    await f.check(secondId);
    assert.equal(
      (
        await db.collection("checkoutDeliveryIncidents").doc(secondId).get()
      ).get("state"),
      "sent",
    );
    assert.equal(f.managerMessages().length, 1);
    assert.match(f.messages.at(-1)!.text, /Тестове відділення/);
    const { purgeExpiredDeliveryIncidents } = serverModule<
      typeof import("../../src/lib/server/checkout/delivery-retention.ts")
    >("src/lib/server/checkout/delivery-retention.ts", {
      "../firestore": { firebaseAdminDatabase: () => db },
    });
    await purgeExpiredDeliveryIncidents(start + 7 * 86400_000);
    assert.equal((await row.ref.get()).exists, false);
    assert.ok(
      (await db.collection("checkoutDeliveryIncidents").doc(secondId).get())
        .exists,
    );
  },
);

test("control events mark both Errors messages and never instruct staff to contact a customer", async (t) => {
  const f = fixture(t);
  const id = await f.record({ ...f.input, control: true });
  f.setTime(f.due);
  await f.check(id);
  assert.match(id, /^NP-TEST-/);
  assert.equal(f.messages.length, 2);
  for (const message of f.messages) {
    assert.equal(message.topic, "123");
    assert.match(message.text, /^\[TEST\] ТЕСТОВЕ СПОВІЩЕННЯ\n/);
    assert.ok(message.text.includes(id));
  }
  assert.doesNotMatch(f.messages[1]!.text, /зателефонуйте/);
});

test("confirmed Telegram refusals stop after three checked attempts", async (t) => {
  const f = fixture(t);
  const id = await f.record();
  f.setDelivery({ state: "retry", afterSeconds: 60 });
  for (let i = 0; i < 2; i++) {
    f.setTime(f.due + i * 60_000);
    await assert.rejects(f.check(id), { seconds: 60 });
  }
  f.setTime(f.due + 120_000);
  await f.check(id);
  await f.check(id);
  assert.equal(f.row(id).state, "rejected");
  assert.equal(f.managerMessages().length, 3);
});

test("a pinned production task reads the current flag before it tries to send", async (t) => {
  const f = fixture(t);
  const id = await f.record();
  process.env.APP_ENV = "production";
  f.setTime(f.due);
  let response = Response.json({}, { status: 503 });
  const fetchFlag = t.mock.method(
    globalThis,
    "fetch",
    async (url: URL, options: RequestInit) => {
      assert.equal(
        url.href,
        "https://caviar.net.ua/api/internal/checkout-delivery-test",
      );
      assert.equal(
        new Headers(options.headers).get("authorization"),
        "Bearer " + process.env.CRON_SECRET,
      );
      assert.equal(options.redirect, "error");
      assert.equal(options.cache, "no-store");
      return response;
    },
  );
  await assert.rejects(f.check(id), /production check failed/);
  assert.equal(f.row(id).state, "pending");
  assert.equal(f.row(id).attempts, 0);
  response = Response.json({ enabled: false });
  await f.check(id);
  assert.equal(fetchFlag.mock.callCount(), 2);
  assert.equal(f.row(id).state, "disabled");
  assert.equal(f.messages.length, 1);
  const next = await f.record({
    ...f.input,
    key: randomUUID(),
    items: [{ variantId: "new-pack", quantity: 1 }],
  });
  f.setTime(f.due + 30 * 60_000);
  response = Response.json({ enabled: true });
  await f.check(next);
  assert.equal(fetchFlag.mock.callCount(), 3);
  assert.equal(f.row(next).state, "sent");
  assert.equal(f.managerMessages().length, 1);
});

test("the queue carries only the incident ID and preserves the original due time on republication", async (t) => {
  const calls: unknown[][] = [];
  class Queue {
    constructor(options: { routing: string }) {
      assert.equal(options.routing, "pin");
    }
    send(...args: unknown[]) {
      calls.push(args);
      return Promise.resolve({ messageId: null });
    }
  }
  const { enqueueFollowup } = serverModule<
    typeof import("../../src/lib/server/checkout/followup-queue.ts")
  >("src/lib/server/checkout/followup-queue.ts", {
    "@vercel/queue": { Queue },
  });
  let clock = start;
  t.mock.method(Date, "now", () => clock);
  const id = "NP-1234567890ABCDEF12";
  for (const elapsed of [0, 32000]) {
    clock = start + elapsed;
    await enqueueFollowup(id, start + 1800_000);
  }
  for (const [i, delaySeconds] of [1800, 1768].entries())
    assert.deepEqual(calls[i], [
      "checkout-delivery",
      { id },
      { delaySeconds, retentionSeconds: 7200, idempotencyKey: id },
    ]);
});

test("the Errors follow-up names an unformed set order without a fictitious weight", async (t) => {
  const f = fixture(t);
  const id = await f.record({
    ...f.input,
    items: [
      {
        variantId: "promo-big-boss",
        quantity: 2,
        priceMinor: 1555000,
        version: "v1",
      },
    ],
    totalMinor: 3110000,
  });
  f.setTime(f.due);
  await f.check(id);
  await f.check(id);
  assert.deepEqual(
    f.messages.map((m) => m.topic),
    ["123", "123"],
  );
  assert.match(f.messages[1]!.text, /BIG BOSS × 2/);
  assert.doesNotMatch(f.messages[1]!.text, /undefined|v1/);
});
