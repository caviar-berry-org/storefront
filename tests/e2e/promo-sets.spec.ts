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
