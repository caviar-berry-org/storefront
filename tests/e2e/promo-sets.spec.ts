import { test, expect } from "@playwright/test";
import {
  christmasCampaign,
  christmasSets,
} from "../../src/content/christmas-sets";
import { campaignActive } from "../../src/domain/promo-sets";

const preview =
  process.env.PROMO_SETS_ENABLED === "true" &&
  campaignActive(christmasCampaign, new Date());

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
      if (!preview) {
        await expect(grid).toHaveCount(0);
        await expect(page.locator(".hero + #ikra + #gifts")).toHaveCount(1);
        await expect(page.locator('a[href*="/promo-sets/"]')).toHaveCount(0);
        expect(
          (await request.get("/" + locale + "/promo-sets/big-boss")).status(),
        ).toBe(404);
        expect(media).toEqual([]);
        return;
      }
      await expect(
        page.locator(".hero + #promo-sets + #ikra + #gifts"),
      ).toHaveCount(1);
      await expect(grid.locator("article")).toHaveCount(4);
      expect(media).toEqual([]);
      for (const { data, id } of christmasSets) {
        const card = grid.locator("#promo-" + id);
        await card.scrollIntoViewIfNeeded();
        await expect(card.locator("h3")).toContainText(data.name[locale]);
        await expect(
          card.locator("a[href='/" + locale + "/promo-sets/" + id + "']"),
        ).toHaveCount(3);
        for (const { variantId, quantity } of data.items) {
          const link = card.locator('a[href$="?variant=' + variantId + '"]');
          await expect(link).toHaveAttribute("target", "_blank");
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
    "a missing component never leaves a partial set in the gallery in " +
      locale,
    async ({ page }) => {
      test.skip(!preview, "Requires the isolated seasonal catalogue");
      await page.route("**/assets/img/promo-sets/premium-100-*.webp", (route) =>
        route.fulfill({ status: 404, body: "" }),
      );
      await page.goto("/" + locale + "/promo-sets/big-boss");
      const card = page.locator("main article[data-set]");
      await expect(card.getByRole("status")).toBeVisible();
      await expect(card.locator("[data-pack]")).toHaveCount(0);
      await expect(card.locator("a[data-item]")).toHaveCount(4);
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
        expect(
          action &&
            details &&
            Math.abs(action.x - details.x) < 1 &&
            details.y >= action.y + action.height,
        ).toBeTruthy();
      }
      const photo = sold.locator('[role="img"]');
      await expect(photo).toHaveCSS("opacity", "0.72");
      if ((page.viewportSize()?.width ?? 0) > 760) {
        const link = sold.locator('a[href$="?variant=trout-200"]');
        if (!hasTouch) {
          await link.hover();
          await expect(photo).toHaveCSS("opacity", "1");
          await expect(
            sold.locator('[data-pack="trout-100"]').first(),
          ).toHaveCSS("opacity", "0.47");
          await page.mouse.move(0, 0);
          await expect(photo).toHaveCSS("opacity", "0.72");
        }
        await link.focus();
        await expect(photo).toHaveCSS("opacity", "1");
        await expect(sold.locator('[data-pack="trout-200"]')).toHaveCount(5);
        await expect(sold.locator('[data-pack="trout-100"]').first()).toHaveCSS(
          "opacity",
          "0.47",
        );
      }
      await open.click();
      const form = page.locator(".inquiry-form");
      await expect(form).toContainText(christmasSets[3]!.data.name[locale]);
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
      await page.goto("/" + locale + "/promo-sets/christmas");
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
      await article.locator(".acc-btn").click();
      await expect(delivery).toBeVisible();
      await expect(delivery.getByRole("listitem")).toHaveCount(3);
      await expect(delivery).toContainText("Apple Pay");
      await expect(delivery).toContainText(locale === "ua" ? "Києва" : "Kyiv");
      await expect(delivery).toContainText(/таксі|taxi/i);
      await expect(article).not.toContainText(/31 грудня|31 December/);
      await article.locator(".acc-btn").click();
      const related = page.locator("main section a");
      await expect(related).toHaveCount(3);
      if ((page.viewportSize()?.width ?? 0) > 760) {
        await page.evaluate(() => document.fonts.ready);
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
      await expect(article.locator("[aria-busy=false]")).toHaveCount(1);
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
    },
  );
}

test("the mobile set panel reserves its full height after safe area changes", async ({
  page,
}) => {
  test.skip(
    !preview || (page.viewportSize()?.width ?? 0) > 640,
    "Active mobile set page only",
  );
  await page.goto("/ua/promo-sets/good-company");
  const panel = page.locator(".pp-purchase");
  await expect(panel).toHaveCSS("position", "fixed");
  await expect(panel.locator("button")).toHaveCount(1);
  await expect(panel.locator("del, strong, time")).toHaveCount(0);
  const price = page.locator("article strong");
  await price.evaluate((element) =>
    element.scrollIntoView({ block: "center", behavior: "instant" }),
  );
  await expect(price).toBeInViewport();
  await page.evaluate(() =>
    window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }),
  );
  await expect(price).not.toBeInViewport();
  await expect(panel.getByRole("button")).toBeInViewport();
  await expect(page.locator("article time")).toHaveCount(1);
  await expect(page.locator("article [data-stock=out]")).toHaveCount(1);
  await page.addStyleTag({
    content: ".pp-purchase{padding-bottom:44px!important}",
  });
  await expect
    .poll(async () =>
      page.evaluate(() =>
        Math.abs(
          document.querySelector(".pp-purchase")!.getBoundingClientRect()
            .height -
            document.querySelector("footer+div")!.getBoundingClientRect()
              .height,
        ),
      ),
    )
    .toBeLessThan(1);
});
