import { expect, test } from "@playwright/test";
import { parseConsent, consentCookie } from "../../src/domain/consent";
import { isolateRequestBudget } from "./client-identity";
import { tracking } from "../../src/content/tracking";

test.use({
  storageState: { cookies: [], origins: [] },
  reducedMotion: "reduce",
});

test.beforeEach(async ({ context, page }) => {
  await isolateRequestBudget(page);
  await context.route(
    /^https?:\/\/(?:[^/]+\.)?facebook\.(?:net|com)\//,
    (route) => route.abort(),
  );
});

for (const accepted of [true, false]) {
  test(`${accepted ? "accept" : "decline"} survives reload and language change and can be reversed`, async ({
    page,
    context,
  }) => {
    const banner = page.getByRole("region", {
      name: /^(Cookies|Файли cookie)$/,
    });
    const purchases = process.env.CAVIAR_GA4_PURCHASE_SMOKE === "1";
    const readChoice = async () => {
      const cookie = (await context.cookies()).find(
        (c) => c.name === consentCookie,
      );
      return parseConsent(
        decodeURIComponent(cookie?.value ?? ""),
        tracking.consentVersion,
      );
    };
    await page.goto("/ua/offer");
    await expect(banner).toBeVisible();
    expect(await readChoice()).toBeNull();
    await banner
      .getByRole("button", { name: accepted ? "Прийняти" : "Відхилити" })
      .click();
    await expect(banner).toHaveCount(0);
    await page.reload();
    const first = await readChoice();
    expect(first).toMatchObject({ analytics: accepted, marketing: accepted });
    expect(Boolean(first?.purchaseGrant)).toBe(accepted && purchases);
    await page.goto("/en");
    const launcher = page.locator(".cookie-launcher");
    await expect(launcher).toBeHidden();
    await expect(
      page.locator("footer").getByRole("button", { name: "Cookie settings" }),
    ).toHaveCount(0);
    await page.evaluate(() =>
      window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }),
    );
    await expect(launcher).toBeVisible();
    await expect(launcher).toHaveAttribute("data-tone", "dark");
    await expect
      .poll(() =>
        launcher
          .evaluate((button) => ({
            button: Math.round(button.getBoundingClientRect().bottom),
            contacts: Math.round(
              document.querySelector(".fb-about")!.getBoundingClientRect().top,
            ),
          }))
          .then(({ button, contacts }) => contacts - button),
      )
      .toBeGreaterThanOrEqual(10);
    await launcher.click();
    await expect(banner).toBeFocused();
    await expect(banner.getByRole("checkbox")).toHaveCount(0);
    if ((page.viewportSize()?.width ?? 0) <= 560) {
      const centers = await banner
        .locator("h2, .cookie-current, .cookie-close")
        .evaluateAll((items) =>
          items.map((el) => {
            const { top, height } = el.getBoundingClientRect();
            return top + height / 2;
          }),
        );
      expect(centers).toHaveLength(3);
      expect(Math.max(...centers) - Math.min(...centers)).toBeLessThan(1);
    }
    await page.keyboard.press("Escape");
    await expect(launcher).toBeFocused();
    await page.goto("/en/offer#cookies");
    const settings = page
      .locator("#cookies")
      .getByRole("button", { name: "Cookie settings" });
    await settings.click();
    await expect(banner.getByRole("checkbox")).toHaveCount(purchases ? 3 : 2);
    await expect(banner).toContainText(
      accepted ? "Currently: allowed" : "Currently: declined",
    );
    await page.keyboard.press("Escape");
    await expect(settings).toBeFocused();
    await page.evaluate(() =>
      window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }),
    );
    await launcher.click();
    await banner
      .getByRole("button", {
        name: accepted ? "Decline" : "Accept",
        exact: true,
      })
      .click();
    const reversed = await readChoice();
    expect(reversed).toMatchObject({
      analytics: !accepted,
      marketing: !accepted,
    });
    expect(Boolean(reversed?.purchaseGrant)).toBe(!accepted && purchases);
  });
}

test("the gift footer keeps cookie settings in the corner until contacts approach", async ({
  page,
}) => {
  const viewport = page.viewportSize()!;
  if (viewport.width >= 900) {
    await page.setViewportSize({ ...viewport, height: 440 });
  }
  await page.goto("/en/gifts/premium");
  const footer = page.locator("footer .fb");
  const banner = page.getByRole("region", { name: "Cookies" });
  const launcher = page.getByRole("button", { name: "Cookie settings" });
  await banner.getByRole("button", { name: "Decline", exact: true }).click();
  await expect(launcher).toBeHidden();

  async function scrollFooterIntoView(depth: number) {
    await footer.evaluate((element, depth) => {
      window.scrollTo({
        top:
          scrollY + element.getBoundingClientRect().top - innerHeight + depth,
        behavior: "instant",
      });
    }, depth);
  }
  const bottomInset = () =>
    launcher.evaluate((el) =>
      Math.round(innerHeight - el.getBoundingClientRect().bottom),
    );
  await scrollFooterIntoView(8);
  await expect(launcher).toBeVisible();
  await expect.poll(bottomInset).toBe(16);
  await expect(launcher).not.toHaveAttribute("data-tone", "dark");
  await scrollFooterIntoView(100);
  await expect(launcher).toHaveAttribute("data-tone", "dark");
  await expect.poll(bottomInset).toBe(16);

  await page.evaluate(() =>
    window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }),
  );
  await expect
    .poll(() =>
      launcher.evaluate((el) =>
        Math.round(
          document.querySelector(".fb-about")!.getBoundingClientRect().top -
            el.getBoundingClientRect().bottom,
        ),
      ),
    )
    .toBe(12);
  await launcher.click();
  await expect(banner).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(launcher).toBeFocused();
});

test("scroll collapses an ignored notice for this session without granting consent", async ({
  page,
  context,
}) => {
  await page.goto("/en");
  const banner = page.locator("#cookie-banner");
  await expect(banner).toBeVisible({ timeout: 10000 });
  await banner.getByRole("link").focus();
  await page.evaluate(() =>
    window.scrollTo({ top: innerHeight * 1.5, behavior: "instant" }),
  );
  await expect(banner).toBeVisible();
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.mouse.move(0, 0);
  await page.evaluate(() =>
    window.scrollTo({ top: innerHeight * 2, behavior: "instant" }),
  );
  const launcher = page.locator(".cookie-launcher");
  await expect(launcher).toBeVisible();
  await page.reload();
  await expect(launcher).toBeVisible();
  expect((await context.cookies()).some((c) => c.name === consentCookie)).toBe(
    false,
  );
  await launcher.click();
  await expect(banner).toBeVisible();
  await expect(banner.getByRole("checkbox")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(launcher).toBeFocused();
});

for (const { locale, link, settingsLabel } of [
  {
    locale: "ua",
    link: "Про файли cookie",
    settingsLabel: "Налаштування cookie",
  },
  { locale: "en", link: "Cookie policy", settingsLabel: "Cookie settings" },
]) {
  test(`${locale} cookie policy link lands on the clause and settings reopen the notice`, async ({
    page,
  }) => {
    await page.goto(`/${locale}`);
    const banner = page.locator(".cookie-banner");
    const policy = banner.getByRole("link", { name: link, exact: true });
    await expect(policy).toHaveAttribute("href", `/${locale}/offer#cookies`, {
      timeout: 10000,
    });
    await policy.click();
    await expect(page).toHaveURL(new RegExp(`/${locale}/offer#cookies$`));
    await expect(page.locator(".cookie-launcher")).toBeVisible();
    await expect(banner).toBeHidden();

    const clause = page.locator("#cookies");
    await expect(clause.locator("p").first()).toHaveText(/^12\.11\./);
    await expect
      .poll(async () =>
        clause.evaluate(
          (element) =>
            element.getBoundingClientRect().top >=
              document.querySelector("#hdr")!.getBoundingClientRect().bottom -
                1 && element.getBoundingClientRect().top < innerHeight,
        ),
      )
      .toBe(true);
    const settings = clause.getByRole("button", { name: settingsLabel });
    await settings.click();
    await expect(banner).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(settings).toBeFocused();
  });
}

test("cart stays above consent and the promotion waits for the notice", async ({
  page,
}) => {
  await page.clock.install();
  await page.goto("/en");
  await expect(page.locator("#cookie-banner")).toBeVisible({ timeout: 10000 });
  await page.locator("#hdr").getByRole("button", { name: /Cart/ }).click();
  await expect(page.locator("dialog#cart")).toBeVisible();
  expect(
    await page.locator("#cookie-banner").evaluate((el) => {
      const r = el.getBoundingClientRect();
      return !!document
        .elementFromPoint(r.left + 8, r.top + 8)
        ?.closest("dialog");
    }),
  ).toBe(true);
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog#cart")).toHaveCount(0);
  await page.clock.fastForward(26000);
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await page
    .locator("#cookie-banner")
    .getByRole("button", { name: "Decline" })
    .click();
  await page.clock.fastForward(1200);
  await expect(
    page.getByRole("dialog", { name: /on your first order/ }),
  ).toBeVisible();
});

test("static pages omit consent controls and blocked storage still permits a choice", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(document, "cookie", { get: () => "", set: () => {} });
    Object.defineProperty(window, "sessionStorage", {
      get: () => {
        throw new DOMException("Blocked", "SecurityError");
      },
    });
  });
  await page.goto("/en/offer?static=1");
  await expect(page.locator("html")).toHaveClass(/static/);
  await expect(page.locator(".cookie-launcher, .cookie-banner")).toHaveCount(0);
  await page.goto("/en/offer");
  const banner = page.locator("#cookie-banner");
  await banner.getByRole("button", { name: "Decline" }).click();
  const launcher = page.locator(".cookie-launcher");
  await page.evaluate(() =>
    scrollTo({ top: document.body.scrollHeight, behavior: "instant" }),
  );
  await launcher.click();
  await expect(banner).toContainText("Currently: declined");
});

test("button order follows the row or column when the viewport changes", async ({
  page,
}) => {
  await page.setViewportSize({ width: 393, height: 852 });
  await page.goto("/ua/offer");
  const actions = page.locator(".cookie-actions .btn");
  await expect(actions).toHaveText(["Відхилити", "Прийняти"]);
  const first = await actions.first().boundingBox();
  const second = await actions.last().boundingBox();
  expect(second!.y).toBe(first!.y);
  expect(Math.min(first!.height, second!.height)).toBeGreaterThanOrEqual(44);
  expect(second!.x).toBeGreaterThan(first!.x);
  await page.setViewportSize({ width: 320, height: 568 });
  await expect(actions).toHaveText(["Прийняти", "Відхилити"]);
  const top = await actions.first().boundingBox();
  const bottom = await actions.last().boundingBox();
  expect(bottom!.x).toBe(top!.x);
  expect(bottom!.y).toBeGreaterThanOrEqual(top!.y + top!.height);
  await actions.first().focus();
  await page.keyboard.press("Tab");
  await expect(actions.last()).toBeFocused();
});

test("closing a draft leaves the saved categories unchanged", async ({
  page,
  context,
}) => {
  await page.goto("/en/offer");
  const banner = page.getByRole("region", { name: "Cookies", exact: true });
  const analytics = banner.getByRole("checkbox", {
    name: "Site analytics",
    exact: true,
  });
  const marketing = banner.getByRole("checkbox", { name: "Marketing" });
  await expect(banner).toBeVisible();
  await expect(banner.getByRole("button")).toHaveText(["Decline", "Accept"]);
  await expect(banner.getByRole("checkbox")).toHaveCount(0);

  const settings = page.locator("#cookies").getByRole("button", {
    name: "Cookie settings",
  });
  await settings.click();
  await expect(banner).toBeFocused();
  await expect(analytics).not.toBeChecked();
  await expect(marketing).not.toBeChecked();
  await analytics.check();
  await banner.getByRole("button", { name: "Save choices" }).click();
  await expect(settings).toBeFocused();
  await settings.click();
  await expect(analytics).toBeChecked();
  await expect(marketing).not.toBeChecked();
  await analytics.uncheck();
  await marketing.check();
  await page.keyboard.press("Escape");
  await expect(settings).toBeFocused();

  const cookie = (await context.cookies()).find(
    ({ name }) => name === consentCookie,
  );
  expect(
    parseConsent(
      decodeURIComponent(cookie?.value ?? ""),
      tracking.consentVersion,
    ),
  ).toMatchObject({ analytics: true, marketing: false });

  await settings.click();
  await expect(analytics).toBeChecked();
  await expect(marketing).not.toBeChecked();
});
