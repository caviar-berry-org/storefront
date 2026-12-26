import { expect, test, type Page } from "@playwright/test";
import { tracking } from "../../src/content/tracking";
import {
  consentCookie,
  parseConsent,
  serializeConsent,
} from "../../src/domain/consent";
import { initialCaviar } from "../../src/lib/catalog-fixtures";
import { CART_KEY } from "../../src/domain/cart";
import { chooseBranch, mockDelivery } from "./delivery-fixture";

const { origin, measurementId } = tracking.google;
const optOut = `ga-disable-${measurementId}`;
const slug = "premium";

test.use({
  storageState: { cookies: [], origins: [] },
  reducedMotion: "reduce",
});
test.skip(
  process.env.CAVIAR_GA4_SMOKE !== "1",
  "Requires a local production build with SITE_URL set to the canonical origin.",
);

function commands(page: Page) {
  return page.evaluate(() =>
    ((window as Window & { dataLayer?: IArguments[] }).dataLayer ?? []).map(
      (entry) => Array.from(entry),
    ),
  );
}

test("Accept includes purchases and a paid receipt respects a later opt-out", async ({
  page,
  context,
}) => {
  test.skip(
    process.env.CAVIAR_GA4_PURCHASE_SMOKE !== "1",
    "Requires the local purchase flag and a dummy secret.",
  );
  const id = "a".repeat(40);
  let paid = false;
  let reports = 0;
  await page.route(`${origin}/api/orders/${id}/purchase`, (route) => {
    reports++;
    return route.fulfill({ status: 204 });
  });
  await page.route(`${origin}/api/orders/${id}`, (route) =>
    route.fulfill({
      json: {
        id,
        number: "CB-TEST",
        status: "processing",
        method: "iban",
        payment: paid ? "paid" : "pending",
        discountMinor: 0,
        totalMinor: 300,
        lines: [],
      },
    }),
  );
  await page.goto(`${origin}/en/offer#cookies`);
  const banner = page.locator("#cookie-banner");
  await banner.getByRole("button", { name: "Accept", exact: true }).click();
  const settings = page
    .locator("#cookies")
    .getByRole("button", { name: "Cookie settings" });
  await settings.click();
  const purchase = banner.getByRole("checkbox", {
    name: "Confirmed purchases",
  });
  await expect(purchase).toBeChecked();
  await purchase.uncheck();
  await banner.getByRole("button", { name: "Save choices" }).click();
  await page.reload();
  await settings.click();
  await expect(banner).toContainText("Currently: partly allowed");
  await expect(
    banner.getByRole("checkbox", { name: "Site analytics" }),
  ).toBeChecked();
  await expect(
    banner.getByRole("checkbox", { name: "Marketing" }),
  ).toBeChecked();
  await expect(purchase).not.toBeChecked();
  await purchase.check();
  await banner.getByRole("button", { name: "Save choices" }).click();
  await page.goto(`${origin}/en/order/${id}`);
  await expect(
    page.getByText("CB-TEST", { exact: false }).first(),
  ).toBeVisible();
  expect(reports).toBe(0);
  await page.goto(`${origin}/en/offer#cookies`);
  await settings.click();
  await context.setOffline(true);
  await purchase.uncheck();
  await banner.getByRole("button", { name: "Save choices" }).click();
  await context.setOffline(false);
  paid = true;
  await page.goto(`${origin}/en/order/${id}`);
  await expect(
    page.getByRole("heading", { name: "Payment received" }),
  ).toBeVisible();
  expect(reports).toBe(0);
  expect(await commands(page)).toEqual([]);
});

async function events(page: Page, name: string) {
  return (await commands(page))
    .filter(([command, event]) => command === "event" && event === name)
    .map(([, , payload]) => payload);
}

for (const responds of [true, false]) {
  test(`checkout ${responds ? "awaits delayed purchase identifiers" : "continues when purchase identifiers are unavailable"}`, async ({
    page,
    context,
  }) => {
    test.skip(
      process.env.CAVIAR_GA4_PURCHASE_SMOKE !== "1",
      "Requires the local purchase flag and a dummy secret.",
    );
    await page.addInitScript((key) => {
      localStorage.setItem(
        key,
        JSON.stringify([{ variantId: "hybrid-50", quantity: 1 }]),
      );
    }, CART_KEY);
    await mockDelivery(page);
    await page.route("https://www.googletagmanager.com/gtag/js?**", (route) =>
      route.fulfill({
        contentType: "application/javascript",
        body: `
          const queue = window.dataLayer;
          const push = queue.push.bind(queue);
          queue.push = (...entries) => {
            for (const entry of entries) {
              if (entry[0] !== "get") continue;
              const started = performance.now();
              const reply = () => setTimeout(
                () => entry[3](entry[2] === "client_id" ? "12345.67890" : 1796990000),
                Math.max(0, 850 - (performance.now() - started)),
              );
              document.addEventListener("release-ga4-identifiers", reply, { once: true });
            }
            return push(...entries);
          };
        `,
      }),
    );
    await page.route(`${origin}/api/checkout`, (route) =>
      route.fulfill({ status: 503, json: { code: "CHECKOUT_UNAVAILABLE" } }),
    );
    await page.goto(`${origin}/ua/offer`);
    await page.getByRole("button", { name: "Прийняти", exact: true }).click();
    const stored = (await context.cookies(origin)).find(
      (cookie) => cookie.name === consentCookie,
    );
    const grant = parseConsent(
      decodeURIComponent(stored?.value ?? ""),
      tracking.consentVersion,
    )?.purchaseGrant;
    expect(grant).toMatch(/^[a-f0-9]{32}$/);
    await page.goto(`${origin}/en`);
    await page.locator("#hdr").getByRole("button", { name: /Cart/ }).click();
    await page
      .locator("#cart")
      .getByRole("button", { name: "Place order" })
      .click();
    const checkout = page.locator("#checkout");
    await checkout.getByLabel("Full name").fill("Test Shopper");
    await checkout.getByLabel("Phone number").fill("098 111 22 33");
    await checkout
      .getByLabel("Email", { exact: true })
      .fill("shopper@example.com");
    await chooseBranch(checkout);
    await checkout.getByRole("checkbox").check();

    const posted = page.waitForRequest(`${origin}/api/checkout`);
    await checkout.locator("button[type=submit]").click();
    if (responds) {
      await expect(checkout.locator("form")).toHaveAttribute(
        "aria-busy",
        "true",
      );
      await page.evaluate(() =>
        document.dispatchEvent(new Event("release-ga4-identifiers")),
      );
    }
    const request = await posted;
    expect(request.postDataJSON().purchase).toEqual(
      responds
        ? { grant, clientId: "12345.67890", sessionId: 1796990000 }
        : undefined,
    );
    await expect(checkout.locator("form")).toHaveAttribute(
      "aria-busy",
      "false",
    );
  });
}

test("attributes a tagged landing only on the first view after analytics consent", async ({
  page,
}) => {
  const campaign =
    "utm_source=instagram&utm_medium=social&utm_campaign=Winter-2026";
  await page.goto(
    `${origin}/en/offer?${campaign}&email=private%40example.com&srsltid=unrelated#cookies`,
  );
  const banner = page.locator("#cookie-banner");
  await expect(banner).toBeVisible();
  expect(await commands(page)).toEqual([]);

  await page
    .locator("#cookies")
    .getByRole("button", { name: "Cookie settings" })
    .click();
  await banner
    .getByRole("checkbox", { name: "Site analytics", exact: true })
    .check();
  await banner.getByRole("button", { name: "Save choices" }).click();
  await expect
    .poll(() => events(page, "page_view"))
    .toEqual([
      expect.objectContaining({
        page_location: `${origin}/en/offer?${campaign}`,
      }),
    ]);

  await page
    .getByRole("link", { name: "Back to the storefront", exact: false })
    .click();
  await expect
    .poll(() => events(page, "page_view"))
    .toEqual([
      expect.objectContaining({
        page_location: `${origin}/en/offer?${campaign}`,
      }),
      expect.objectContaining({
        page_location: `${origin}/en`,
        page_referrer: `${origin}/en/offer`,
      }),
    ]);
});

test("carries valid campaign fields across storefront navigation before consent", async ({
  page,
}) => {
  await page.goto(
    `${origin}/en?utm_source=partner.example&utm_medium=private%40example.com&utm_campaign=Winter`,
  );
  const banner = page.locator("#cookie-banner");
  await expect(banner).toBeVisible();
  await page.locator('footer a[href="/en/offer"]').first().click();
  await expect(page).toHaveURL(`${origin}/en/offer`);
  expect(await commands(page)).toEqual([]);

  await page
    .locator("#cookies")
    .getByRole("button", { name: "Cookie settings" })
    .click();
  await banner
    .getByRole("checkbox", { name: "Site analytics", exact: true })
    .check();
  await banner.getByRole("button", { name: "Save choices" }).click();
  await expect
    .poll(() => events(page, "page_view"))
    .toEqual([
      expect.objectContaining({
        page_location: `${origin}/en/offer?utm_source=partner.example&utm_campaign=Winter`,
      }),
    ]);
});

test("withdrawal stops queued GA4 requests without blocking other traffic", async ({
  page,
}) => {
  const hits: string[] = [];
  await page.route("https://*.google-analytics.com/g/collect?**", (route) => {
    hits.push(new URL(route.request().url()).searchParams.get("en")!);
    return route.fulfill({ status: 204 });
  });
  await page.goto(`${origin}/en/offer#cookies`);
  const banner = page.locator("#cookie-banner");
  const settings = page
    .locator("#cookies")
    .getByRole("button", { name: "Cookie settings" });
  const accept = banner.getByRole("button", { name: "Accept", exact: true });
  await accept.click();
  await expect.poll(() => events(page, "page_view")).toHaveLength(1);
  const collector = `https://region1.google-analytics.com/g/collect?tid=${measurementId}`;
  const flush = (url: string) =>
    page.evaluate(async (url) => {
      await fetch(url, { method: "POST", mode: "no-cors" });
    }, url);
  await flush(collector + "&en=allowed");
  await settings.click();
  const analytics = banner.getByRole("checkbox", { name: "Site analytics" });
  const save = banner.getByRole("button", { name: "Save choices" });
  await analytics.uncheck();
  await save.click();
  await flush(collector + "&en=late");
  await page.evaluate(
    (url) => navigator.sendBeacon(url),
    collector + "&en=beacon",
  );
  await flush(
    "https://www.google-analytics.com/g/collect?tid=G-OTHER&en=other",
  );
  await settings.click();
  await analytics.check();
  await save.click();
  await expect.poll(() => events(page, "page_view")).toHaveLength(2);
  await flush(collector + "&en=stale");
  await flush(collector + "&en=page_view");
  await flush(collector + "&en=renewed");
  expect(hits).toEqual(["allowed", "other", "page_view", "renewed"]);
});

test("records only the current product after opt-in and stops after withdrawal", async ({
  page,
}) => {
  await page.goto(`${origin}/en/products/${slug}`);
  const banner = page.locator("#cookie-banner");
  const packs = page.locator(".b-packs label");
  await banner.getByRole("button", { name: "Decline" }).click();
  await packs.nth(1).click();
  expect(await commands(page)).toEqual([]);
  await page.evaluate(() =>
    scrollTo({ top: document.body.scrollHeight, behavior: "instant" }),
  );
  const launcher = page.locator(".cookie-launcher");
  await expect(launcher).toHaveAttribute("data-visible", "true");
  await launcher.click();
  await banner.getByRole("button", { name: "Accept", exact: true }).click();
  await expect
    .poll(() => events(page, "view_item"))
    .toEqual([
      expect.objectContaining({
        items: [expect.objectContaining({ item_id: "premium-100" })],
      }),
    ]);
  await launcher.click();
  await banner.getByRole("button", { name: "Decline" }).click();
  await packs.first().click();
  await expect(packs.first().locator("input")).toBeChecked();
  expect(await events(page, "view_item")).toHaveLength(1);
  expect(await events(page, "page_view")).toHaveLength(1);
});

for (const locale of ["ua", "en"] as const) {
  test(`reports the active ${locale} promo detail as one set after consent`, async ({
    page,
  }) => {
    test.skip(
      process.env.CAVIAR_GA4_PROMO_SMOKE !== "1",
      "Requires the local Christmas fixture and production tag smoke.",
    );
    const path = `${origin}/${locale}/promo-sets/new-year-antistress`;
    await page.goto(path + "?utm_source=test");
    const detail = page.locator('article[data-set="new-year-antistress"]');
    await expect(detail).toBeVisible();
    expect(await commands(page)).toEqual([]);
    await page
      .locator("#cookie-banner")
      .getByRole("button", {
        name: locale === "ua" ? "Прийняти" : "Accept",
        exact: true,
      })
      .click();
    await expect
      .poll(() => events(page, "view_item"))
      .toEqual([
        expect.objectContaining({
          page_location: path,
          currency: "UAH",
          value: 4850,
          items: [
            {
              item_id: "promo-new-year-antistress",
              item_name:
                locale === "ua"
                  ? "Новорічний антистрес"
                  : "New Year’s Anti-Stress",
              item_variant: "set",
              price: 4850,
              quantity: 1,
            },
          ],
        }),
      ]);
    await page
      .locator("#hdr")
      .getByRole("button", { name: /Cart|Кошик/ })
      .click();
    await page.keyboard.press("Escape");
    await expect(detail).toBeVisible();
    expect(await events(page, "view_item")).toHaveLength(1);
  });

  test(`reports the visible ${locale} SKU on the page and in the modal`, async ({
    page,
    context,
    request,
  }) => {
    await context.addCookies([
      {
        name: consentCookie,
        value: encodeURIComponent(
          serializeConsent({
            version: tracking.consentVersion,
            decidedAt: Date.now(),
            analytics: true,
            marketing: false,
          }),
        ),
        url: origin,
      },
    ]);
    const product = initialCaviar().find(({ id }) => id === slug)!.data.copy[
      locale
    ];
    const pack = product.variants[1]!;
    const feed = await request.get("/feeds/google-merchant-ua.xml");
    const xml = await feed.text();
    expect(feed.ok()).toBe(true);
    expect(xml).toContain(`<g:id>${pack.id}</g:id>`);
    expect(xml).not.toContain("checkout-test");
    const path = `/${locale}/products/${slug}`;
    await page.goto(`${origin}${path}?variant=${pack.id}&email=private`);
    await expect(page.locator(`input[value="${pack.id}"]`)).toBeChecked();
    await expect
      .poll(() => events(page, "view_item"))
      .toEqual([
        expect.objectContaining({
          page_location: origin + path,
          currency: "UAH",
          value: pack.priceMinor / 100,
          items: [
            {
              item_id: pack.id,
              item_name: product.name,
              item_variant: `${pack.weightGrams} g`,
              price: pack.priceMinor / 100,
              quantity: 1,
            },
          ],
        }),
      ]);
    await page.goto(`${origin}/${locale}`);
    await page.locator(`.cc-foot a[href="${path}"]`).click();
    const modal = page.locator("#pmodal");
    await expect(modal).toBeVisible();
    const first = await modal.locator(".b-packs input:checked").inputValue();
    await expect
      .poll(() => events(page, "view_item"))
      .toEqual([
        expect.objectContaining({
          items: [expect.objectContaining({ item_id: first })],
        }),
      ]);
    await modal
      .locator(".b-packs label")
      .filter({
        has: page.locator(`input[value="${pack.id}"]`),
      })
      .click();
    await expect
      .poll(() => events(page, "view_item"))
      .toEqual([
        expect.objectContaining({
          items: [expect.objectContaining({ item_id: first })],
        }),
        expect.objectContaining({
          items: [expect.objectContaining({ item_id: pack.id })],
        }),
      ]);
    expect(await events(page, "page_view")).toHaveLength(2);
  });
}

test("reports committed cart changes and one event per cart and checkout opening", async ({
  page,
  context,
}) => {
  await context.addCookies([
    {
      name: consentCookie,
      value: encodeURIComponent(
        serializeConsent({
          version: tracking.consentVersion,
          decidedAt: Date.now(),
          analytics: true,
          marketing: false,
        }),
      ),
      url: origin,
    },
  ]);
  await page.addInitScript((key) => {
    localStorage.setItem(
      key,
      JSON.stringify([{ variantId: "hybrid-50", quantity: 1 }]),
    );
  }, CART_KEY);
  let accepted = false;
  await page.route("**/api/cart/variant", (route) =>
    accepted
      ? route.fulfill({ json: { limit: 2, priceMinor: 123456 } })
      : route.fulfill({ status: 503, json: {} }),
  );
  await page.goto(`${origin}/ua/products/hybrid`);
  await page.locator("#hdr").getByRole("button", { name: /Кошик/ }).click();
  const cart = page.locator("#cart");
  const quantity = cart.locator(".ci .qty input");
  await expect.poll(() => events(page, "view_cart")).toHaveLength(1);
  await quantity.fill("5");
  await quantity.press("Enter");
  await expect(
    cart.locator(".cart-line-feedback").filter({ visible: true }).first(),
  ).toBeVisible();
  expect(await events(page, "add_to_cart")).toEqual([]);
  accepted = true;
  await quantity.fill("5");
  await quantity.press("Enter");
  await expect(quantity).toHaveValue("2");
  await expect
    .poll(() => events(page, "add_to_cart"))
    .toEqual([
      expect.objectContaining({
        currency: "UAH",
        value: 1234.56,
        items: [
          expect.objectContaining({
            item_id: "hybrid-50",
            price: 1234.56,
            quantity: 1,
          }),
        ],
      }),
    ]);
  expect(await events(page, "view_cart")).toHaveLength(1);
  const remove = cart.getByRole("button", { name: /Видалити з кошика/ });
  await remove.click();
  await cart.getByRole("button", { name: "Повернути" }).click();
  expect(await events(page, "remove_from_cart")).toEqual([]);
  await cart.getByRole("button", { name: "Оформити замовлення" }).click();
  await expect(page.locator("#checkout")).toBeVisible();
  await expect
    .poll(() => events(page, "begin_checkout"))
    .toEqual([
      expect.objectContaining({
        value: 2469.12,
        items: [expect.objectContaining({ item_id: "hybrid-50", quantity: 2 })],
      }),
    ]);
  await page
    .locator("#checkout")
    .getByRole("button", { name: /До кошика/ })
    .click();
  await expect.poll(() => events(page, "view_cart")).toHaveLength(2);
  await remove.click();
  await expect(cart.locator(".ci")).toHaveCount(0, { timeout: 7000 });
  await expect
    .poll(() => events(page, "remove_from_cart"))
    .toEqual([
      expect.objectContaining({
        value: 2469.12,
        items: [expect.objectContaining({ item_id: "hybrid-50", quantity: 2 })],
      }),
    ]);
  expect(await events(page, "begin_checkout")).toHaveLength(1);
  expect(await events(page, "page_view")).toHaveLength(1);
});

test.beforeEach(async ({ context, baseURL }, testInfo) => {
  test.skip(
    testInfo.project.name !== "desktop",
    "Run the production tag smoke once.",
  );
  const local = new URL(baseURL!);
  if (local.protocol !== "http:" || local.hostname !== "127.0.0.1") {
    throw new Error(
      "Start the analytics smoke against a local loopback server.",
    );
  }
  // The browser sees the production host, but neither it nor the trackers get traffic.
  await context.route(`${origin}/**`, async (route) => {
    const url = new URL(route.request().url());
    const response = await route.fetch({
      url: new URL(url.pathname + url.search, local).href,
      maxRedirects: 0,
    });
    await route.fulfill({ response });
  });
  await context.route(
    /^https:\/\/(?:[^/]+\.)?(?:google-analytics\.com|googletagmanager\.com|facebook\.com|facebook\.net)\//,
    (route) =>
      route.fulfill({ contentType: "application/javascript", body: "" }),
  );
});

for (const analytics of [false, true]) {
  for (const marketing of [false, true]) {
    test(`previous consent is ignored and new choices gate analytics=${analytics}, marketing=${marketing}`, async ({
      page,
      context,
    }) => {
      await context.addCookies([
        {
          name: consentCookie,
          value: encodeURIComponent(
            serializeConsent({
              version: tracking.consentVersion - 1,
              decidedAt: Date.now(),
              analytics: !analytics,
              marketing: !marketing,
              purchaseGrant: "a".repeat(32),
            }),
          ),
          url: origin,
        },
      ]);
      const requested: string[] = [];
      page.on("request", (request) => {
        if (/googletagmanager\.com|facebook\.net/.test(request.url()))
          requested.push(request.url());
      });
      await page.goto(`${origin}/en/offer?email=private%40example.com#cookies`);
      const banner = page.getByRole("region", { name: "Cookies", exact: true });
      await expect(banner).toBeVisible();
      await expect(banner.getByRole("checkbox")).toHaveCount(0);
      expect(requested).toEqual([]);
      await page
        .locator("#cookies")
        .getByRole("button", { name: "Cookie settings" })
        .click();
      const analyticsChoice = banner.getByRole("checkbox", {
        name: "Site analytics",
        exact: true,
      });
      const marketingChoice = banner.getByRole("checkbox", {
        name: "Marketing",
      });
      await expect(analyticsChoice).not.toBeChecked();
      await expect(marketingChoice).not.toBeChecked();
      await analyticsChoice.setChecked(analytics);
      await marketingChoice.setChecked(marketing);
      expect(requested).toEqual([]);
      await banner.getByRole("button", { name: "Save choices" }).click();
      await expect(banner).toHaveCount(0);

      if (analytics) {
        await expect
          .poll(() => commands(page))
          .toEqual(
            expect.arrayContaining([
              [
                "consent",
                "default",
                {
                  analytics_storage: "denied",
                  ad_storage: "denied",
                  ad_user_data: "denied",
                  ad_personalization: "denied",
                },
              ],
              ["consent", "update", { analytics_storage: "granted" }],
              [
                "config",
                measurementId,
                expect.objectContaining({
                  send_page_view: false,
                  allow_google_signals: false,
                  allow_ad_personalization_signals: false,
                }),
              ],
              [
                "event",
                "page_view",
                expect.objectContaining({
                  send_to: measurementId,
                  page_location: `${origin}/en/offer`,
                }),
              ],
            ]),
          );
        const queued = await commands(page);
        const initialization = queued.findIndex(([name]) => name === "js");
        expect(queued[initialization - 1]).toEqual([
          "set",
          { send_page_view: false },
        ]);
        expect(
          queued.filter(
            ([name, event]) => name === "event" && event === "page_view",
          ),
        ).toHaveLength(1);
      }
      if (marketing)
        await expect
          .poll(() => requested.some((url) => url.includes("facebook.net")))
          .toBe(true);

      const stored = (await context.cookies(origin)).find(
        (cookie) => cookie.name === consentCookie,
      );
      expect(decodeURIComponent(stored!.value)).toMatch(
        new RegExp(
          `^v=${tracking.consentVersion}&a=${Number(analytics)}&m=${Number(marketing)}&t=\\d+$`,
        ),
      );
      expect(
        requested.filter((url) => url.includes("googletagmanager.com")),
      ).toHaveLength(Number(analytics));
      expect(
        requested.filter((url) => url.includes("facebook.net")),
      ).toHaveLength(Number(marketing));
      if (!analytics) expect(await commands(page)).toEqual([]);
    });
  }
}

test("revocation wins an in-flight SDK load and removes cookies", async ({
  page,
  context,
}) => {
  let completeLoad!: () => void;
  const pending = new Promise<void>((resolve) => {
    completeLoad = resolve;
  });
  await page.route("https://www.googletagmanager.com/**", async (route) => {
    await pending;
    await route.fulfill({
      contentType: "application/javascript",
      body: "window.analyticsSmokeLoaded = true;",
    });
  });
  try {
    await page.goto(`${origin}/en/offer`);
    const banner = page.getByRole("region", { name: "Cookies", exact: true });
    const script = page.waitForRequest("https://www.googletagmanager.com/**");
    await banner.getByRole("button", { name: "Accept", exact: true }).click();
    await script;
    await context.addCookies([
      { name: "_ga", value: "stub", url: origin },
      {
        name: `_ga_${measurementId.slice(2)}`,
        value: "stub",
        domain: ".caviar.net.ua",
        path: "/",
        secure: true,
      },
    ]);
    const settings = page
      .locator("#cookies")
      .getByRole("button", { name: "Cookie settings" });
    await settings.click();
    await banner
      .getByRole("checkbox", { name: "Site analytics", exact: true })
      .uncheck();
    await banner.getByRole("button", { name: "Save choices" }).click();
    completeLoad();
    await expect
      .poll(() =>
        page.evaluate(() => Reflect.get(window, "analyticsSmokeLoaded")),
      )
      .toBe(true);
    expect(await page.evaluate((key) => Reflect.get(window, key), optOut)).toBe(
      true,
    );
    expect(
      (await context.cookies(origin)).filter(({ name }) =>
        name.startsWith("_ga"),
      ),
    ).toEqual([]);
    expect(
      (await commands(page)).filter(
        ([command]) => command === "config" || command === "event",
      ),
    ).toEqual([]);

    await settings.click();
    await banner
      .getByRole("checkbox", { name: "Site analytics", exact: true })
      .check();
    await banner.getByRole("button", { name: "Save choices" }).click();
    await expect
      .poll(
        async () =>
          (await commands(page)).filter(([command]) => command === "event")
            .length,
      )
      .toBe(1);
    await settings.click();
    await banner
      .getByRole("checkbox", { name: "Site analytics", exact: true })
      .uncheck();
    await banner.getByRole("button", { name: "Save choices" }).click();
    expect(await page.evaluate((key) => Reflect.get(window, key), optOut)).toBe(
      true,
    );
    expect((await commands(page)).at(-1)).toEqual([
      "consent",
      "update",
      expect.objectContaining({ analytics_storage: "denied" }),
    ]);
  } finally {
    completeLoad();
  }
});

test("a gift landing enables the existing cart only after analytics consent", async ({
  page,
}) => {
  await page.addInitScript((key) => {
    localStorage.setItem(
      key,
      JSON.stringify([{ variantId: "hybrid-50", quantity: 1 }]),
    );
  }, CART_KEY);
  const path = `${origin}/en/gifts/tasting`;
  await page.goto(`${path}?utm_source=instagram&email=private%40example.com`);
  const banner = page.locator("#cookie-banner");
  await expect(banner).toBeVisible();
  expect(await commands(page)).toEqual([]);
  await banner.getByRole("button", { name: "Accept", exact: true }).click();
  await expect
    .poll(() => events(page, "page_view"))
    .toEqual([
      expect.objectContaining({
        page_location: `${path}?utm_source=instagram`,
      }),
    ]);
  await page.locator("#hdr").getByRole("button", { name: /Cart/ }).click();
  await expect
    .poll(() => events(page, "view_cart"))
    .toEqual([expect.objectContaining({ page_location: path })]);
  expect(await events(page, "view_item")).toEqual([]);
  expect(await events(page, "page_view")).toHaveLength(1);
});

test("counts modal routes once and stops on excluded pages", async ({
  page,
  context,
}) => {
  await context.addCookies([
    {
      name: consentCookie,
      value: encodeURIComponent(
        serializeConsent({
          version: tracking.consentVersion,
          decidedAt: Date.now(),
          analytics: true,
          marketing: false,
        }),
      ),
      url: origin,
    },
  ]);
  const views = async () =>
    (await commands(page))
      .filter(([command, name]) => command === "event" && name === "page_view")
      .map(
        ([, , params]) => (params as { page_location: string }).page_location,
      );

  await page.goto(`${origin}/en`);
  await expect.poll(views).toEqual([`${origin}/en`]);
  const product = page.locator(`.cc-foot a[href="/en/products/${slug}"]`);
  await product.click();
  await expect
    .poll(views)
    .toEqual([`${origin}/en`, `${origin}/en/products/${slug}`]);
  await page.evaluate(() =>
    history.replaceState(history.state, "", "?email=should-not-escape#detail"),
  );
  await page
    .locator("#pmodal")
    .getByRole("button", { name: /Close/i })
    .first()
    .click();
  await expect
    .poll(views)
    .toEqual([`${origin}/en`, `${origin}/en/products/${slug}`, `${origin}/en`]);

  await page.goto(`${origin}/ua/gifts/not-in-the-catalog`);
  expect(await commands(page)).toEqual([]);
  await page.goto(`${origin}/en/promo-sets/not-in-the-catalog`);
  expect(await commands(page)).toEqual([]);
  await page.goto(`${origin}/en/products/not-in-the-catalog`);
  expect(await commands(page)).toEqual([]);
  await page.goto(`${origin}/en/order/${"a".repeat(40)}`);
  expect(await commands(page)).toEqual([]);
  await page.goto(`${origin}/en/offer?static=1`);
  expect(await commands(page)).toEqual([]);
});

test("a saved refusal stops the tag in another open tab", async ({
  page,
  context,
}) => {
  await page.goto(`${origin}/en/offer`);
  const banner = page.getByRole("region", { name: "Cookies", exact: true });
  await banner.getByRole("button", { name: "Accept", exact: true }).click();
  const secondTab = await context.newPage();
  await secondTab.goto(`${origin}/en`);
  await expect
    .poll(() => secondTab.evaluate((key) => Reflect.get(window, key), optOut))
    .toBe(false);

  await page
    .locator("#cookies")
    .getByRole("button", { name: "Cookie settings" })
    .click();
  await banner
    .getByRole("checkbox", { name: "Site analytics", exact: true })
    .uncheck();
  await banner.getByRole("button", { name: "Save choices" }).click();
  await expect
    .poll(() => secondTab.evaluate((key) => Reflect.get(window, key), optOut))
    .toBe(true);
  expect((await commands(secondTab)).at(-1)).toEqual([
    "consent",
    "update",
    expect.objectContaining({ analytics_storage: "denied" }),
  ]);
});

test("consent totals update the same visit, omit credentials and restart after inactivity", async ({
  page,
}) => {
  const updates: { choice: string; nonce: string; revision: number }[] = [];
  await page.route(origin + "/api/consent-visits", async (route) => {
    const request = route.request();
    expect(await request.headerValue("cookie")).toBeNull();
    expect(await request.headerValue("referer")).toBeNull();
    const data = request.postDataJSON();
    expect(Object.keys(data).sort()).toEqual(["choice", "nonce", "revision"]);
    updates.push(data);
    await route.fulfill({ status: 204 });
  });
  await page.goto(origin + "/en/offer#cookies");
  const banner = page.locator("#cookie-banner");
  const settings = page
    .locator("#cookies")
    .getByRole("button", { name: "Cookie settings" });
  await expect.poll(() => updates.at(-1)?.choice).toBe("undecided");
  await banner.getByRole("button", { name: "Decline" }).click();
  await expect.poll(() => updates.at(-1)?.choice).toBe("declined");
  await settings.click();
  await banner.getByRole("checkbox", { name: "Site analytics" }).check();
  await banner.getByRole("button", { name: "Save choices" }).click();
  await expect.poll(() => updates.at(-1)?.choice).toBe("partial");
  await page.reload();
  await settings.click();
  await banner.getByRole("checkbox", { name: "Marketing" }).check();
  const purchases = banner.getByRole("checkbox", {
    name: "Confirmed purchases",
  });
  if (await purchases.count()) await purchases.check();
  await banner.getByRole("button", { name: "Save choices" }).click();
  await expect.poll(() => updates.at(-1)?.choice).toBe("accepted");
  expect(new Set(updates.map((u) => u.nonce)).size).toBe(1);
  expect([...new Set(updates.map((u) => u.revision))]).toEqual([0, 1, 2, 3]);
  await page.evaluate((version) => {
    const key = "ucb-visit-v" + version;
    const stored = JSON.parse(sessionStorage.getItem(key)!);
    stored.last -= 1800001;
    sessionStorage.setItem(key, JSON.stringify(stored));
  }, tracking.consentVersion);
  await page.reload();
  await expect.poll(() => new Set(updates.map((u) => u.nonce)).size).toBe(2);
  expect(updates.at(-1)).toMatchObject({ choice: "accepted", revision: 0 });
});
