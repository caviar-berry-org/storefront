import assert from "node:assert/strict";
import test from "node:test";
import { serverModule } from "../helpers/server-module.ts";

const telegram = serverModule<
  typeof import("../../src/lib/server/notify/telegram.ts")
>("src/lib/server/notify/telegram.ts", {});

test("a notification never carries a customer's address or number", () => {
  // Crash messages and stack frames quote whatever was submitted, so the sink
  // redacts rather than trusting its callers to.
  for (const [input, expected] of [
    ["Failed for anna.k+tag@example.com", "Failed for [email]"],
    ["phone +380 (99) 143-56-79 rejected", "phone [number] rejected"],
    ["card 4441 1144 2222 3333 declined", "card [number] declined"],
    ["CB-20261117-6EE726E5 refused", "CB-20261117-6EE726E5 refused"],
  ] as const)
    assert.equal(telegram.redact(input), expected, input);
});

test("values are bounded so one long error cannot fill the chat", () => {
  assert.ok(telegram.redact("x".repeat(5000)).length <= 300);
  assert.equal(telegram.redact(undefined), "");
  assert.equal(telegram.redact(null), "");
});

test("a disclosed ticket carries the contact and the customer's own words", async () => {
  process.env.APP_ENV = "production";
  process.env.TELEGRAM_BOT_TOKEN = "test-token";
  process.env.TELEGRAM_CHAT_ID = "-100123";
  const guard = globalThis.fetch;
  let body = "";
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    body = JSON.parse(String(init.body)).text;
    return { ok: true } as Response;
  }) as unknown as typeof fetch;
  try {
    await telegram.notify(
      "submission",
      "Написати нам",
      {
        Контакт: "anna.k@example.com",
        Телефон: "+380 (99) 143-56-79",
        Товари: "Преміум, 50 г × 1\nСтерлядь, 100 г × 2",
      },
      { throttleKey: "ticket-disclosed", disclose: true },
    );
    assert.match(body, /anna\.k@example\.com/);
    assert.match(body, /\+380 \(99\) 143-56-79/);
    assert.match(body, /<b>Товари:<\/b>\nПреміум/);

    await telegram.notify(
      "order",
      "CB-TEST",
      { Коментар: "<call> & wait" },
      { taxi: true, disclose: true, throttleKey: "test-taxi" },
    );
    assert.ok(body.startsWith("⏱️ Таксі по Києву\n"));
    assert.match(body, /&lt;call&gt; &amp; wait/);
    // The same fields without the opt-in stay redacted.
    await telegram.notify(
      "error",
      "checkout.unavailable",
      { Контакт: "anna.k@example.com", Телефон: "+380 (99) 143-56-79" },
      { throttleKey: "ticket-redacted" },
    );
    assert.doesNotMatch(body, /anna\.k@example\.com/);
    assert.match(body, /\[email\]/);
    assert.match(body, /\[number\]/);
  } finally {
    globalThis.fetch = guard;
    process.env.APP_ENV = "development";
    delete process.env.TELEGRAM_BOT_TOKEN;
    delete process.env.TELEGRAM_CHAT_ID;
  }
});

test("without both variables the sink stays silent and never reaches the network", async () => {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chat = process.env.TELEGRAM_CHAT_ID;
  delete process.env.TELEGRAM_BOT_TOKEN;
  delete process.env.TELEGRAM_CHAT_ID;
  try {
    assert.equal(telegram.telegramConfigured(), false);
    // Would throw on any fetch attempt: an unconfigured sink must not try.
    const guard = globalThis.fetch;
    globalThis.fetch = (() => {
      throw new Error("the sink reached the network without a configuration");
    }) as typeof fetch;
    try {
      assert.equal(
        await telegram.notify("error", "checkout.unavailable"),
        false,
      );
    } finally {
      globalThis.fetch = guard;
    }
  } finally {
    if (token !== undefined) process.env.TELEGRAM_BOT_TOKEN = token;
    if (chat !== undefined) process.env.TELEGRAM_CHAT_ID = chat;
  }
});

test("a repeated alert is throttled so a crash loop cannot flood the chat", async () => {
  process.env.APP_ENV = "production";
  process.env.TELEGRAM_BOT_TOKEN = "test-token";
  process.env.TELEGRAM_CHAT_ID = "-100123";
  let sent = 0;
  const guard = globalThis.fetch;
  globalThis.fetch = (async () => {
    sent++;
    return { ok: true } as Response;
  }) as typeof fetch;
  try {
    const key = { throttleKey: "loop" };
    assert.equal(await telegram.notify("crash", "/boom", {}, key), true);
    await telegram.notify("crash", "/boom", {}, key);
    await telegram.notify("crash", "/boom", {}, key);
    assert.equal(sent, 1, "the same crash was announced more than once");
    // A different failure is its own news and still gets through.
    assert.equal(
      await telegram.notify("crash", "/other", {}, { throttleKey: "other" }),
      true,
    );
    assert.equal(sent, 2);
  } finally {
    globalThis.fetch = guard;
    process.env.APP_ENV = "development";
    delete process.env.TELEGRAM_BOT_TOKEN;
    delete process.env.TELEGRAM_CHAT_ID;
  }
});

test("outside production the sink is silent, whatever is configured", async () => {
  // The client reads this chat. DEV deployments and local runs share its
  // credentials, so the environment, not the token, decides who may post.
  process.env.APP_ENV = "development";
  process.env.TELEGRAM_BOT_TOKEN = "test-token";
  process.env.TELEGRAM_CHAT_ID = "-100123";
  const guard = globalThis.fetch;
  globalThis.fetch = (async () => {
    assert.fail("a development notification reached the network");
  }) as unknown as typeof fetch;
  try {
    assert.equal(
      await telegram.notify(
        "crash",
        "/[locale]/page",
        {},
        { throttleKey: "dev" },
      ),
      false,
    );
  } finally {
    globalThis.fetch = guard;
    delete process.env.TELEGRAM_BOT_TOKEN;
    delete process.env.TELEGRAM_CHAT_ID;
  }
});

test("strict topic delivery distinguishes confirmed refusal from uncertain acceptance", async (t) => {
  const env = {
    APP_ENV: "production",
    TELEGRAM_BOT_TOKEN: "synthetic-token",
    TELEGRAM_CHAT_ID: "-10001",
  };
  for (const [key, value] of Object.entries(env)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
  let entities: { type: "bold"; offset: number; length: number }[] | undefined;
  let provider: () => Response = () =>
    Response.json({ ok: true, result: { message_id: 1 } });
  const post = t.mock.method(
    globalThis,
    "fetch",
    async (_url: string, init: RequestInit) => {
      const request = JSON.parse(String(init.body));
      assert.equal(request.message_thread_id, 42);
      assert.equal(request.text, "synthetic");
      assert.deepEqual(request.entities, entities);
      assert.equal(request.parse_mode, undefined);
      return provider();
    },
  );
  for (const topic of [undefined, "", "0", "-12", "wrong"])
    assert.deepEqual(await telegram.sendTopicMessage(topic, "synthetic"), {
      state: "unrouted",
    });
  assert.equal(post.mock.calls.length, 0);
  const send = () => telegram.sendTopicMessage("42", "synthetic");
  assert.deepEqual(await send(), { state: "sent" });
  entities = [{ type: "bold", offset: 0, length: 9 }];
  assert.deepEqual(
    await telegram.sendTopicMessage("42", { text: "synthetic", entities }),
    { state: "sent" },
  );
  entities = undefined;
  provider = () =>
    Response.json(
      { ok: false, error_code: 429, parameters: { retry_after: 120 } },
      { status: 429 },
    );
  assert.deepEqual(await send(), { state: "retry", afterSeconds: 120 });
  provider = () =>
    Response.json({ ok: false, error_code: 403 }, { status: 403 });
  assert.deepEqual(await send(), { state: "rejected" });
  provider = () => new Response(null, { status: 502 });
  assert.deepEqual(await send(), { state: "unknown" });
  provider = () => {
    throw new Error("timeout");
  };
  assert.deepEqual(await send(), { state: "unknown" });
});
