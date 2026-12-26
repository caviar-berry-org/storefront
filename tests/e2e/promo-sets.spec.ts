import { test, expect } from "@playwright/test";
import { christmasCampaign } from "../../src/content/christmas-sets";
import { newYearSets } from "../../src/content/new-year-sets";
import { campaignActive } from "../../src/domain/promo-sets";

const preview =
  process.env.PROMO_SETS_ENABLED === "true" &&
  campaignActive(christmasCampaign, new Date());

test("a short desktop fits the garland and both rows of actions", async ({
  page,
}, testInfo) => {
  test.skip(
    !preview || testInfo.project.name !== "desktop",
    "Seasonal desktop layout",
  );
  await page.setViewportSize({ width: 1496, height: 816 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/ua#promo-sets");
  await page.evaluate(() => document.fonts.ready);
  await expect
    .poll(() =>
      page.locator("#promo-sets").evaluate((el) => {
        const header = document.getElementById("hdr")!.getBoundingClientRect();
        const lights = el
          .querySelector('[data-winter-effect="lights"]')!
          .getBoundingClientRect();
        const last = el
          .querySelector("article:last-child")!
          .getBoundingClientRect();
        return lights.top + 12 >= header.bottom && last.bottom <= innerHeight;
      }),
    )
    .toBe(true);
});

test("set thumbnails fit the first screen independently of the description", async ({
  page,
}, testInfo) => {
  test.skip(!preview || testInfo.project.name !== "desktop", "Seasonal layout");
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const [width, height] of [
    [1496, 816],
    [834, 600],
  ] as const) {
    await page.setViewportSize({ width, height });
    const bottoms = [];
    for (const { id } of newYearSets) {
      await page.goto("/ua/promo-sets/" + id);
      const gallery = page.locator("article [role=region]");
      await expect(gallery.locator("[aria-busy=false]")).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const bottom = () =>
        gallery
          .locator("[aria-pressed]")
          .last()
          .evaluate((el) => el.getBoundingClientRect().bottom);
      const initial = await bottom();
      expect(initial, id).toBeLessThanOrEqual(height - 4);
      bottoms.push(initial);
      await gallery.locator("[aria-pressed]").last().click();
      await expect(gallery.locator("[aria-busy=false]")).toBeVisible();
      expect(await bottom()).toBeCloseTo(initial, 0);
    }
    expect(Math.max(...bottoms) - Math.min(...bottoms)).toBeLessThanOrEqual(1);
  }
});

test("a landscape phone keeps the full gallery width with natural scrolling", async ({
  page,
}, testInfo) => {
  test.skip(
    !preview || testInfo.project.name !== "mobile",
    "Seasonal mobile layout",
  );
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto("/ua/promo-sets/big-boss-new-year");
  const gallery = page.locator("article [role=region]");
  const photo = gallery.locator("button[aria-haspopup=dialog]");
  await expect(photo).toBeEnabled();
  const contact = page.locator(".floating-contact");
  await expect(contact).toBeHidden();
  expect((await photo.boundingBox())!.width).toBeCloseTo(
    (await gallery.boundingBox())!.width,
    0,
  );
  const last = gallery.locator("[aria-pressed]").last();
  await last.tap();
  await expect(last).toHaveAttribute("aria-pressed", "true");
  await expect(gallery.locator("[aria-busy=false]")).toBeVisible();
  await page.setViewportSize({ width: 834, height: 1194 });
  await expect(contact).toBeVisible();
});

test("fullscreen keeps the Premium crop and lid pivots aligned with the jars", async ({
  page,
}) => {
  test.skip(!preview, "Requires the isolated seasonal catalogue");
  for (const { id } of newYearSets) {
    await page.goto("/ua/promo-sets/" + id);
    const layers = '[data-frame="0"] [data-pack] img';
    const geometry = (images: Element[]) =>
      images.flatMap((image) => {
        const jar = getComputedStyle(image.closest("[data-pack]")!);
        const style = getComputedStyle(image);
        const width = parseFloat(style.width);
        const height = parseFloat(style.height);
        const [x, y] = style.transformOrigin.split(" ").map(parseFloat);
        return [
          width / parseFloat(jar.width),
          height / parseFloat(jar.height),
          x! / width,
          y! / height,
        ];
      });
    const card = page.locator("main article[data-set]");
    const open = card.locator("button[aria-haspopup=dialog]");
    await expect(open).toBeEnabled();
    const expected = await card.locator(layers).evaluateAll(geometry);
    expect(expected.length).toBeGreaterThan(0);
    await open.click();
    const zoom = page.locator(".zoom-stage [aria-busy=false]");
    await expect(zoom).toBeVisible();
    await page.keyboard.press("+");
    const actual = await zoom.locator(layers).evaluateAll(geometry);
    expect(actual).toHaveLength(expected.length);
    actual.forEach((value, i) => expect(value).toBeCloseTo(expected[i]!, 2));
    await page.keyboard.press("Escape");
  }
});

for (const locale of ["ua", "en"] as const) {
  test(
    "Christmas catalogue respects the server gate and pack quantities in " +
      locale,
    async ({ page, request }) => {
      await page.addInitScript(() => {
        sessionStorage.setItem("ucb-pop", "1");
        sessionStorage.setItem("ucb-loaded", "1");
      });
      await page.emulateMedia({ reducedMotion: "reduce" });
      const media: string[] = [];
      page.on("request", (req) => {
        if (req.url().includes("/assets/img/promo-sets/"))
          media.push(req.url());
      });
      await page.goto("/" + locale);
      const grid = page.locator("#promo-sets");
      const heroAction = page.locator(".hb-text > .b-link");
      const target = preview ? "promo-sets" : "ikra";
      await expect(heroAction).toHaveAttribute("href", `/${locale}#${target}`);
      await expect(
        page.locator(`#hdr a[href="/${locale}#ikra"]`).first(),
      ).toBeAttached();
      if (!preview) {
        await expect(grid).toHaveCount(0);
        await expect(page.locator(".hero + #ikra + #gifts")).toHaveCount(1);
        await expect(page.locator('a[href*="/promo-sets/"]')).toHaveCount(0);
        expect(
          (
            await request.get("/" + locale + "/promo-sets/big-boss-new-year")
          ).status(),
        ).toBe(404);
        expect(media).toEqual([]);
        await heroAction.focus();
        await heroAction.press("Enter");
        await expect(page).toHaveURL(new RegExp(`/${locale}#${target}$`));
        return;
      }
      await expect(
        page.locator(".hero + #promo-sets + #ikra + #gifts"),
      ).toHaveCount(1);
      await expect(grid.locator("article")).toHaveCount(4);
      for (const old of ["christmas", "anti-stress", "big-boss"]) {
        expect(
          (await request.get(`/${locale}/promo-sets/${old}`)).status(),
        ).toBe(404);
      }
      const html = await (
        await request.get(
          "/" + locale + "/promo-sets/new-year-antistress?utm_source=test",
        )
      ).text();
      expect(html).toContain('rel="canonical"');
      expect(html).toContain('rel="alternate" hrefLang="x-default"');
      expect(html).toContain('name="robots" content="noindex');
      expect(html).not.toMatch(/rel="canonical"[^>]*utm_source/);
      expect(media).toEqual([]);
      await heroAction.focus();
      await heroAction.press("Enter");
      await expect(page).toHaveURL(new RegExp(`/${locale}#${target}$`));
      for (const { data, id } of newYearSets) {
        const card = grid.locator("#promo-" + id);
        await card.scrollIntoViewIfNeeded();
        await expect(card.locator("h3")).toContainText(data.name[locale]);
        const weight = card.locator("h3 ~ div b");
        await expect(weight).toHaveCSS("font-weight", "600");
        await expect(weight).toHaveCSS("color", "rgb(223, 190, 135)");
        await expect(card.locator(":scope > a > span").last()).toHaveCSS(
          "border-top-style",
          "dotted",
        );
        await expect(
          card.locator("a[href='/" + locale + "/promo-sets/" + id + "']"),
        ).toHaveCount(data.extras?.length ? 4 : 3);
        if (data.slogan) {
          await expect(card.locator("h3 + div + p")).toHaveText(
            data.slogan[locale],
          );
          await expect(card.locator("h3 + div + p")).toHaveCSS(
            "font-style",
            "italic",
          );
          const more = card.getByRole("link", {
            name: /Повний склад набору|Full contents/,
            includeHidden: true,
          });
          const desktop = (page.viewportSize()?.width ?? 0) > 760;
          await expect(more).toBeVisible({ visible: desktop });
          await expect(more).toHaveText("");
          await expect(more.locator("svg")).toHaveCount(1);
          const spoon = newYearSets.find((r) => r.id === "big-boss-new-year")!
            .data.extras![0]![locale];
          const gift = card.getByText(spoon, { exact: true });
          await expect(gift).toBeVisible({
            visible: id === "big-boss-new-year",
          });
          if (desktop) {
            const icon = await more.boundingBox();
            const title = await card.locator("h3").boundingBox();
            expect(
              Math.abs(icon!.x + icon!.width / 2 - title!.x - title!.width / 2),
            ).toBeLessThan(1);
            if (id === "big-boss-new-year")
              expect(icon!.y + icon!.height).toBeLessThanOrEqual(
                (await gift.boundingBox())!.y + 1,
              );
          }
          for (const extra of data.extras!.slice(-2))
            await expect(card).not.toContainText(extra[locale]);
        }
        for (const { variantId, quantity } of data.items) {
          const link = card.locator('a[href$="?variant=' + variantId + '"]');
          await expect(link).not.toHaveAttribute("target", "_blank");
          await expect(link).toBeVisible({
            visible: (page.viewportSize()?.width ?? 0) > 760,
          });
          await expect(
            card.locator('[data-pack="' + variantId + '"]'),
          ).toHaveCount(quantity);
        }
      }
      expect(media.every((url) => !url.includes("serving-"))).toBe(true);
    },
  );

  test(
    "a set ingredient opens its exact pack in the same tab in " + locale,
    async ({ page }) => {
      test.skip(!preview, "Requires the isolated seasonal catalogue");
      await page.addInitScript(() => {
        sessionStorage.setItem("ucb-loaded", "1");
        sessionStorage.setItem("ucb-pop", "1");
      });
      await page.emulateMedia({ reducedMotion: "reduce" });
      const set = "/" + locale + "/promo-sets/good-company";
      const pack = "/" + locale + "/products/trout?variant=trout-200";
      await page.goto(set);
      const back = page.locator(".storefront-back");
      await expect(back).toHaveAttribute("href", "/" + locale + "#promo-sets");
      await back.click();
      const section = page.locator("#promo-sets");
      await expect(section).toBeVisible();
      await expect
        .poll(() =>
          section.evaluate((el) =>
            Math.abs(
              el.getBoundingClientRect().top -
                parseFloat(getComputedStyle(el).scrollMarginTop),
            ),
          ),
        )
        .toBeLessThanOrEqual(2);
      const lights = section.locator('[data-winter-effect="lights"]');
      expect(
        await lights.evaluate(
          (el) =>
            el.getBoundingClientRect().top +
            12 -
            document.getElementById("hdr")!.getBoundingClientRect().bottom,
        ),
      ).toBeGreaterThanOrEqual(0);
      expect(
        await section.evaluate((el) => el.clientHeight >= innerHeight),
      ).toBe(true);
      await page.locator("#promo-good-company h3 a").click();
      await expect(page).toHaveURL(set);
      await page.locator('a[data-item][href="' + pack + '"]').click();
      await expect(page).toHaveURL(pack);
      await expect(
        page.locator('.product-packs input[value="trout-200"]'),
      ).toBeChecked();
      expect(page.context().pages()).toHaveLength(1);
      await expect(page.locator(".pp-thumbs").first()).not.toHaveCSS(
        "position",
        "sticky",
      );
      await page.goBack();
      await expect(page).toHaveURL(set);
      await expect(
        page.locator("main article[data-set=good-company]"),
      ).toBeVisible();
    },
  );

  test(
    "a missing component never leaves a partial set in the gallery in " +
      locale,
    async ({ page }) => {
      test.skip(!preview, "Requires the isolated seasonal catalogue");
      await page.route("**/assets/img/promo-sets/premium-100-*.webp", (route) =>
        route.fulfill({ status: 404, body: "" }),
      );
      await page.goto("/" + locale + "/promo-sets/big-boss-new-year");
      const card = page.locator("main article[data-set]");
      await expect(card.getByRole("status")).toBeVisible();
      await expect(card.locator("[data-pack]")).toHaveCount(0);
      await expect(card.locator("a[data-item]")).toHaveCount(3);
    },
  );
}

for (const locale of ["ua", "en"] as const)
  test(
    "set notification keeps contact and idempotency key on retry in " + locale,
    async ({ page, hasTouch }) => {
      test.skip(!preview, "Requires the isolated seasonal catalogue");
      const attempts: string[] = [];
      await page.addInitScript(() => {
        sessionStorage.setItem("ucb-loaded", "1");
        sessionStorage.setItem("ucb-pop", "1");
      });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.route("**/api/inquiries", async (route) => {
        const r = route.request();
        expect(r.postDataJSON().targetId).toBe("promo-sets/good-company");
        expect(r.postDataJSON().variantId).toBeUndefined();
        expect(r.postDataJSON().promoVersion).toContain("trout-200");
        attempts.push(r.headers()["idempotency-key"]!);
        await route.fulfill(
          attempts.length === 1
            ? { status: 503, json: { code: "INQUIRY_UNAVAILABLE" } }
            : { status: 200, json: { accepted: true } },
        );
      });
      await page.goto("/" + locale + "#promo-good-company");
      const open = page.locator("#promo-good-company button");
      const sold = page.locator("#promo-good-company");
      await expect(sold).toHaveAttribute("data-sold-out", "true");
      const label = locale === "ua" ? "Немає в наявності" : "Out of stock";
      await expect(sold.locator("a [data-stock=out]")).toHaveText(label);
      await expect(sold.getByText(label, { exact: true })).toHaveCount(1);
      if ((page.viewportSize()?.width ?? 0) <= 760) {
        const action = await open.boundingBox();
        const details = await sold.locator("a").last().boundingBox();
        expect(action).not.toBeNull();
        expect(details).not.toBeNull();
        if (details!.x < action!.x + action!.width) {
          expect(Math.abs(action!.x - details!.x)).toBeLessThan(1);
          expect(details!.y).toBeGreaterThanOrEqual(action!.y + action!.height);
        }
        expect(details!.x + details!.width).toBeLessThanOrEqual(
          page.viewportSize()!.width,
        );
      }
      const photo = sold.locator('[role="img"]');
      await expect(photo).toHaveCSS("opacity", "1");
      await expect(photo).toHaveCSS("filter", "brightness(0.74)");
      if ((page.viewportSize()?.width ?? 0) > 760) {
        const link = sold.locator('a[href$="?variant=trout-200"]');
        if (!hasTouch) {
          await link.hover();
          await expect(photo).toHaveCSS("filter", "none");
          await expect(
            sold.locator('[data-pack="trout-100"]').first(),
          ).toHaveCSS("opacity", "0.47");
          await page.mouse.move(0, 0);
          await expect(photo).toHaveCSS("opacity", "1");
          await expect(photo).toHaveCSS("filter", "brightness(0.74)");
        }
        await link.focus();
        await expect(photo).toHaveCSS("filter", "none");
        await expect(sold.locator('[data-pack="trout-200"]')).toHaveCount(5);
        await expect(sold.locator('[data-pack="trout-100"]').first()).toHaveCSS(
          "opacity",
          "0.47",
        );
      }
      await open.click();
      const form = page.locator(".inquiry-form");
      await expect(form).toContainText(newYearSets[3]!.data.name[locale]);
      const email = form.locator('[name="contact"]');
      await form.locator('[name="name"]').fill("Anna");
      await email.fill("broken");
      await form.getByRole("checkbox").check();
      const submit = form.locator('[type="submit"]');
      await submit.click();
      await expect(email).toHaveAttribute("aria-invalid", "true");
      expect(attempts).toHaveLength(0);
      await email.fill("anna@example.com");
      await submit.click();
      await expect(form.getByRole("alert")).toBeVisible();
      await expect(email).toHaveValue("anna@example.com");
      await submit.click();
      await expect(page.getByRole("dialog")).toContainText(
        locale === "ua" ? "якщо набір" : "if the set",
      );
      expect(attempts).toHaveLength(2);
      expect(attempts[0]).toBeTruthy();
      expect(attempts[0]).toBe(attempts[1]);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
    },
  );

for (const locale of ["ua", "en"] as const) {
  test(
    "set gallery waits for the next frame and restores focus in " + locale,
    async ({ page }) => {
      test.skip(!preview, "Requires the isolated seasonal catalogue");
      await page.addInitScript(() => {
        sessionStorage.setItem("ucb-loaded", "1");
        sessionStorage.setItem("ucb-pop", "1");
      });
      await page.emulateMedia({ reducedMotion: "reduce" });
      let hits = 0;
      await page.route("**/serving-19-1450.webp", async (route) => {
        hits++;
        if (hits === 1) return route.fulfill({ status: 404, body: "" });
        return route.continue();
      });
      await page.goto("/" + locale + "/promo-sets/new-year-antistress");
      const article = page.locator("main article"),
        thumbs = article.locator("button[aria-pressed]");
      await expect(thumbs).toHaveCount(4);
      await expect(page.locator("[role=timer]")).toBeVisible();
      await expect(page.locator("main time")).toHaveCount(1);
      await expect(
        article.locator(".pp-purchase :is(del, strong, time)"),
      ).toHaveCount(0);
      const note = await article.locator("time").boundingBox();
      const price = await article.locator("strong").boundingBox();
      expect(note && price && note.y > price.y + price.height).toBeTruthy();
      const delivery = article.locator(".pp-delivery");
      const toggle = article.locator(".acc-btn");
      await page.evaluate(() => document.fonts.ready);
      await toggle.evaluate((el) =>
        el.scrollIntoView({ block: "center", behavior: "instant" }),
      );
      const galleryTop = () =>
        article
          .getByRole("region")
          .evaluate((el) => el.getBoundingClientRect().top);
      const before = await galleryTop();
      const stripBottom = () =>
        thumbs.last().evaluate((el) => el.getBoundingClientRect().bottom);
      const strip = await stripBottom();
      const width = page.viewportSize()?.width ?? 0;
      if (width > 760) {
        const gap = await thumbs
          .first()
          .evaluate(
            (el) =>
              el.getBoundingClientRect().top -
              el
                .closest('[role="region"]')!
                .firstElementChild!.getBoundingClientRect().bottom,
          );
        expect(gap).toBeGreaterThanOrEqual(11);
        expect(gap).toBeLessThanOrEqual(width > 1240 ? 24 : 20);
      }
      await expect(article.locator("h1")).toHaveText(
        locale === "ua"
          ? "Набір «Новорічний антистрес»"
          : "“New Year’s Anti-Stress” Set",
      );
      await toggle.click();
      await expect(article.locator("h1 + div + p")).toHaveCSS(
        "font-style",
        "italic",
      );
      await expect(article).not.toContainText(christmasCampaign.ready[locale]);
      for (const extra of newYearSets[0]!.data.extras!)
        await expect(
          article.getByText(extra[locale], { exact: true }),
        ).toBeVisible();
      const weight = article.locator("h1 ~ div b");
      await expect(weight).toHaveText(
        locale === "ua" ? "200 г ікри" : "200 g of caviar",
      );
      await expect(weight).toHaveCSS("color", "rgb(135, 104, 53)");
      await expect(delivery).toBeVisible();
      expect(Math.abs((await stripBottom()) - strip)).toBeLessThanOrEqual(1);
      await expect(delivery.getByRole("listitem")).toHaveCount(3);
      await expect(delivery).toContainText("Apple Pay");
      await expect(delivery).toContainText(locale === "ua" ? "Києва" : "Kyiv");
      if (process.env.TAXI_DELIVERY_ENABLED === "true")
        await expect(delivery).toContainText(/таксі|taxi/i);
      else await expect(delivery).not.toContainText(/таксі|taxi/i);
      await expect(article).not.toContainText(/31 грудня|31 December/);
      expect(Math.abs((await galleryTop()) - before)).toBeLessThanOrEqual(1);
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
      expect(Math.abs((await galleryTop()) - before)).toBeLessThanOrEqual(1);
      const related = page.locator("main section a");
      await expect(related).toHaveCount(3);
      if ((page.viewportSize()?.width ?? 0) > 760) {
        for (const selector of ["h3", "del", "strong"]) {
          const tops = await related
            .locator(selector)
            .evaluateAll((items) =>
              items.map((item) => item.getBoundingClientRect().top),
            );
          expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(1);
        }
      }
      await expect(page.locator(".zoom-nav")).toHaveCount(0);
      await expect(
        article.getByRole("region").locator("[aria-busy=false]"),
      ).toHaveCount(1);
      expect(hits).toBe(0);
      await thumbs.nth(2).click();
      await expect(article.getByRole("status")).toBeVisible();
      await expect(article.locator('[data-frame="0"]')).toBeVisible();
      await article.getByRole("status").getByRole("button").click();
      await expect(
        article.locator('[data-frame="2"][aria-hidden=false]'),
      ).toBeVisible();
      const trigger = article.locator("button[aria-haspopup=dialog]");
      await trigger.click();
      const dialog = page.locator("dialog.photo-lightbox");
      await expect(dialog.locator(".zoom-nav")).toHaveCount(2);
      await page.keyboard.press("ArrowLeft");
      await expect(
        dialog.locator('[aria-busy=false] [data-frame="1"]'),
      ).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await expect(trigger).toBeFocused();
      await expect(thumbs.nth(1)).toHaveAttribute("aria-pressed", "true");
      await expect(page.locator("footer[data-block=footer]")).toBeVisible();
      await expect(
        page.locator("main [data-winter-effect=lights]"),
      ).toHaveCount(christmasCampaign.winterDecor ? 1 : 0);
      if (christmasCampaign.winterDecor) {
        await page
          .locator("footer")
          .evaluate((el) => el.scrollIntoView({ behavior: "instant" }));
        const overlap = await page
          .locator("[data-winter-effect=field]")
          .evaluate(
            (el) =>
              el.getBoundingClientRect().bottom -
              document.querySelector("footer")!.getBoundingClientRect().top,
          );
        expect(overlap).toBeLessThanOrEqual(1);
      }
    },
  );
}

test("the mobile sold-out action stays below the campaign dates", async ({
  page,
}) => {
  test.skip(
    !preview || (page.viewportSize()?.width ?? 0) > 640,
    "Active mobile set page only",
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/ua/promo-sets/good-company");
  const article = page.locator("article[data-set]");
  await expect(article).toContainText(christmasCampaign.ready.ua);
  const notify = article.getByRole("button", {
    name: "Повідомити про наявність",
  });
  await expect(article.locator(".pp-purchase")).toHaveCount(0);
  await expect(article.locator("[data-stock=out]")).toHaveCount(1);
  const date = await article.locator("time").boundingBox();
  const action = await notify.boundingBox();
  expect(action!.y).toBeGreaterThanOrEqual(date!.y + date!.height);
  const limited = await article
    .getByText("Кількість наборів обмежена")
    .boundingBox();
  expect(limited!.x).toBeCloseTo(date!.x, 0);
  expect(limited!.y).toBeGreaterThanOrEqual(action!.y + action!.height);
  expect(limited!.y).toBeLessThan(
    (await article.locator(".acc-btn").first().boundingBox())!.y,
  );
  await page.evaluate(() =>
    window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }),
  );
  await expect(notify).not.toBeInViewport();
  await notify.tap();
  await expect(page.locator(".inquiry-form")).toBeVisible();
});

function watchFade(node: Element, selector: string) {
  node.addEventListener("transitionrun", (event) => {
    if (
      event instanceof TransitionEvent &&
      event.propertyName === "opacity" &&
      event.target instanceof Element &&
      event.target.matches(selector)
    )
      node.setAttribute("data-faded", "true");
  });
}

function transitionSeconds(el: Element) {
  return parseFloat(getComputedStyle(el).transitionDuration);
}

test("set photos crossfade after decoding and release the previous frame", async ({
  page,
}) => {
  test.skip(!preview, "Requires the isolated seasonal catalogue");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/ua/promo-sets/big-boss-new-year");
  const gallery = page.locator("article [role=region]");
  const thumbs = gallery.locator("[aria-pressed]");
  const frames = gallery.locator("[data-frame]");
  await expect(gallery.locator("[aria-busy=false]")).toBeVisible();
  await expect(thumbs.first().locator("[data-pack]")).toHaveCount(6);
  await gallery.evaluate(watchFade, "[data-frame]");
  await thumbs.nth(1).click();
  await expect(gallery).toHaveAttribute("data-faded", "true");
  await expect(frames).toHaveCount(1);
  await expect(frames).toHaveAttribute("data-frame", "1");
  const continuous = await gallery.evaluate(async (node) => {
    const buttons = node.querySelectorAll<HTMLButtonElement>("[aria-pressed]");
    let visible = true;
    for (const index of [0, 2, 3, 1, 0, 1]) {
      buttons[index]!.click();
      const start = performance.now();
      do {
        await new Promise(requestAnimationFrame);
        const layers = Array.from(node.querySelectorAll("[data-frame]"));
        if (
          layers.length > 2 ||
          !layers.some((el) => Number(getComputedStyle(el).opacity) > 0)
        )
          visible = false;
      } while (performance.now() - start < 65);
    }
    return visible;
  });
  expect(continuous).toBe(true);
  await expect(gallery.locator('[aria-busy="false"]')).toBeVisible();
  await expect(frames).toHaveCount(1);
  await expect(frames).toHaveAttribute("data-frame", "1");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect
    .poll(() => frames.evaluate(transitionSeconds))
    .toBeLessThan(0.001);
  await thumbs.first().click();
  await expect(frames).toHaveCount(1);
  await expect(frames).toHaveAttribute("data-frame", "0");
  expect(
    await page.locator("article .acc-panel").evaluate(transitionSeconds),
  ).toBeLessThan(0.001);
});

test("ingredient focus fades other jars and restores them on blur", async ({
  page,
}) => {
  test.skip(!preview, "Requires the isolated seasonal catalogue");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/en/promo-sets/big-boss-new-year");
  const card = page.locator("article[data-set]");
  const link = card.locator('a[href$="?variant=trout-200"]');
  const frame = card.locator('[aria-busy=false] [data-frame="0"]');
  const other = frame.locator('[data-pack="premium-100"]').first();
  const selected = frame.locator('[data-pack="trout-200"]');
  await expect(selected).toHaveCount(2);
  await expect(other).toHaveCSS("opacity", "1");
  await other.evaluate(watchFade, "[data-pack]");
  await link.focus();
  await expect(other).toHaveAttribute("data-faded", "true");
  await expect(other).toHaveCSS("opacity", "0.47");
  for (const jar of await selected.all())
    await expect(jar).toHaveCSS("opacity", "1");
  await link.blur();
  await expect(other).toHaveCSS("opacity", "1");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect
    .poll(() => other.evaluate(transitionSeconds))
    .toBeLessThan(0.001);
});

test("portrait photos clear the stock badge without moving thumbnails", async ({
  page,
}) => {
  test.skip(!preview, "Requires the isolated seasonal catalogue");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/ua/promo-sets/good-company");
  const gallery = page.locator("article [role=region]");
  const stock = gallery.locator("[data-stock]");
  const thumbs = gallery.locator("[aria-pressed]");
  await expect(stock).toBeVisible();
  await expect(thumbs).toHaveCount(4);
  await page.evaluate(() => document.fonts.ready);
  await thumbs.last().scrollIntoViewIfNeeded();
  const before = await stock.boundingBox();
  const strip = await thumbs.first().boundingBox();
  await thumbs.last().click();
  const scene = gallery.locator('[aria-busy=false] [data-frame="3"] > img');
  await expect(scene).toHaveCSS("object-fit", "contain");
  const photo = await scene.boundingBox();
  expect(before && photo && photo.y > before.y + before.height).toBeTruthy();
  expect(await stock.boundingBox()).toEqual(before);
  expect(await thumbs.first().boundingBox()).toEqual(strip);
});

test("promo card angles respect manual focus, scroll hysteresis and reduced motion", async ({
  page,
  hasTouch,
}) => {
  test.skip(!preview, "Requires the seasonal catalogue");
  await page.addInitScript(() => {
    sessionStorage.setItem("ucb-loaded", "1");
    sessionStorage.setItem("ucb-pop", "1");
  });
  await page.goto("/ua#promo-good-company");
  const card = page.locator("#promo-good-company");
  const photo = card.locator(":scope > a");
  const above = card.locator("[data-top] [data-overhead]");
  await expect(card.locator("[data-pack]")).toHaveCount(12);
  if (hasTouch) {
    const position = async (fraction: number) =>
      photo.evaluate((node, k) => {
        const box = node.getBoundingClientRect();
        scrollBy({
          top: box.top + box.height / 2 - innerHeight * k,
          behavior: "instant",
        });
      }, fraction);
    await position(0.42);
    await expect(above).toHaveCount(1);
    await position(0.465);
    await page.waitForTimeout(100);
    await expect(above).toHaveCount(1);
    await position(0.56);
  } else {
    await photo.hover();
    await expect(above.locator("img")).toHaveCount(12);
    await page.mouse.move(1, 1);
    await expect(above).toHaveCount(0);
    await page.keyboard.press("Tab");
    await card.locator('a[data-item="1"]').focus();
    await expect(above.locator('img[data-item="1"]')).toHaveCount(5);
    await expect(above.locator('img[data-item="2"]').first()).toHaveCSS(
      "opacity",
      "0.47",
    );
    await page.keyboard.press("Shift+Tab");
    await expect(above).toHaveCount(1);
    await page.emulateMedia({ reducedMotion: "reduce" });
  }
  await expect(above).toHaveCount(0);
  await expect(card.locator("canvas")).toHaveCount(
    christmasCampaign.winterDecor ? 1 : 0,
  );
});

for (const locale of ["ua", "en"] as const) {
  test(
    "a preview-only set explains why checkout is disabled in " + locale,
    async ({ page, request }) => {
      test.skip(!preview, "Requires the isolated seasonal catalogue");
      const status = await request.get(
        "/api/promo-sets/status?locale=" + locale,
      );
      const { campaign } = await status.json();
      expect(campaign.checkout).toBe(false);
      const { variantId, version, priceMinor } = campaign.sets[0];
      await page.addInitScript(
        (line) => {
          sessionStorage.setItem("ucb-loaded", "1");
          sessionStorage.setItem("ucb-pop", "1");
          localStorage.setItem("ucb-cart-v1", JSON.stringify([line]));
        },
        { variantId, version, priceMinor, quantity: 1 },
      );
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("/" + locale);
      await page
        .locator("#hdr")
        .getByRole("button", { name: /Кошик|Cart|Bag|Basket/i })
        .click();
      const cart = page.locator("#cart");
      const cover = cart.locator(".mini");
      await expect(cover).toHaveAttribute(
        "href",
        `/${locale}/promo-sets/new-year-antistress`,
      );
      await expect(cover.locator("[data-pack]")).toHaveCount(3);
      await expect
        .poll(() =>
          cover
            .locator("img")
            .evaluateAll(
              (images) =>
                images.length > 0 &&
                images.every(
                  (image) =>
                    image instanceof HTMLImageElement && image.naturalWidth > 0,
                ),
            ),
        )
        .toBe(true);
      await expect(cart.locator(".cart-foot > button")).toBeDisabled();
      if ((page.viewportSize()?.width ?? 0) <= 640) {
        for (const height of [760, 660, 760]) {
          await page.setViewportSize({ width: 393, height });
          await expect
            .poll(() =>
              cart
                .locator(".cart-foot")
                .evaluate((el) =>
                  Math.abs(el.getBoundingClientRect().bottom - innerHeight),
                ),
            )
            .toBeLessThan(1);
        }
      }
      await expect(cart.locator(".cart-foot > .cart-line-feedback")).toHaveText(
        locale === "ua"
          ? "Оформлення акційних наборів зараз недоступне."
          : "Checkout is currently unavailable for promotional sets.",
      );
    },
  );

  test(
    "an outdated set keeps its own cart row and never clears the individual jar in " +
      locale,
    async ({ page }) => {
      await page.addInitScript(() => {
        sessionStorage.setItem("ucb-loaded", "1");
        sessionStorage.setItem("ucb-pop", "1");
        localStorage.setItem(
          "ucb-cart-v1",
          JSON.stringify([
            { variantId: "premium-100", quantity: 1 },
            {
              variantId: "promo-big-boss-new-year",
              quantity: 2,
              version: "outdated",
              priceMinor: 1555000,
            },
          ]),
        );
      });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("/" + locale);
      await page
        .locator("#hdr")
        .getByRole("button", { name: /Кошик|Cart|Bag|Basket/i })
        .click();
      const cart = page.locator("#cart");
      const rows = cart.locator(".ci");
      await expect(rows).toHaveCount(2);
      await expect(rows.first().locator("input")).toHaveValue("1");
      await expect(rows.last()).toContainText(
        preview ? /BIG BOSS/ : /більше недоступний|no longer available/,
      );
      await expect(cart.locator(".cart-foot > button")).toBeDisabled();
      if (preview) {
        await expect(rows.last()).toContainText(
          locale === "ua" ? "Набір змінився" : "This set has changed",
        );
        await expect(cart.locator("#promo")).toHaveAccessibleDescription(
          locale === "ua"
            ? "Промокоди не діють на акційні набори."
            : "Promo codes do not apply to promotional sets.",
        );
      }
      await rows.last().locator(".ci-remove").click();
      await rows.last().locator(".ci-undo button").click();
      await expect(rows).toHaveCount(2);
      await rows.last().locator(".ci-remove").click();
      await expect(rows).toHaveCount(1, { timeout: 9000 });
      await expect(rows.first().locator("input")).toHaveValue("1");
      await expect(cart.locator(".cart-foot > button")).toBeEnabled();
    },
  );
}

for (const locale of ["ua", "en"] as const) {
  test(
    "expired offers close their card, links and open notification in " + locale,
    async ({ page }) => {
      test.skip(!preview, "Requires the isolated seasonal catalogue");
      let submits = 0;
      await page.route("**/api/inquiries", async (route) => {
        submits++;
        await route.abort();
      });
      await page.addInitScript(() => {
        sessionStorage.setItem("ucb-loaded", "1");
        sessionStorage.setItem("ucb-pop", "1");
      });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.clock.install({ time: new Date("2027-01-14T21:57:00Z") });
      await page.goto("/" + locale + "#promo-good-company");
      const sold = page.locator("#promo-good-company button");
      await sold.click();
      await expect(page.locator(".inquiry-form")).toBeVisible();
      await page.clock.fastForward(181000);
      await page.evaluate(() =>
        window.dispatchEvent(
          new PageTransitionEvent("pageshow", { persisted: true }),
        ),
      );
      await expect(page.locator("#promo-sets")).toHaveCount(0);
      await expect(page.locator(".inquiry-form")).toHaveCount(0);
      await expect(page.getByRole("dialog").getByRole("status")).toBeVisible();
      expect(submits).toBe(0);
    },
  );
}
