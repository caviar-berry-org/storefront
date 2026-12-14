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
        if (req.url().includes("/promo-preview/")) media.push(req.url());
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
      await page.route("**/promo-preview/premium-100-*.webp", (route) =>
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
