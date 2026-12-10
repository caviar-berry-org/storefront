import { expect, test, type Page } from "@playwright/test";
import { tracking } from "../../src/content/tracking";
import { consentCookie, serializeConsent } from "../../src/domain/consent";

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
    test(`v1 is asked again and v2 gates analytics=${analytics}, marketing=${marketing}`, async ({
      page,
      context,
    }) => {
      await context.addCookies([
        {
          name: consentCookie,
          value: encodeURIComponent(
            serializeConsent({
              version: 1,
              decidedAt: Date.now(),
              analytics: true,
              marketing: true,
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
        name: "Analytics",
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
          `^v=2&a=${Number(analytics)}&m=${Number(marketing)}&t=\\d+$`,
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
    await banner.getByRole("checkbox", { name: "Analytics" }).uncheck();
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
    await banner.getByRole("checkbox", { name: "Analytics" }).check();
    await banner.getByRole("button", { name: "Save choices" }).click();
    await expect
      .poll(
        async () =>
          (await commands(page)).filter(([command]) => command === "event")
            .length,
      )
      .toBe(1);
    await settings.click();
    await banner.getByRole("checkbox", { name: "Analytics" }).uncheck();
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
  await banner.getByRole("checkbox", { name: "Analytics" }).uncheck();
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
