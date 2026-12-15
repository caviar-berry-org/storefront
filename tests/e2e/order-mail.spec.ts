import { test, expect } from "@playwright/test";
import { orderMessage } from "../../src/lib/server/mail/templates";
import { paymentDetails } from "../../src/content/payment-details";

for (const locale of ["ua", "en"] as const)
  test(
    "order mail fits a narrow inbox and preserves copyable values in " + locale,
    async ({ page }) => {
      const message = orderMessage(
        {
          id: "example",
          number: "CB-20261215-DEADBEEF",
          createdAt: Date.UTC(2026, 11, 15),
          revision: 1,
          locale,
          type: "iban",
          status: "new",
          payment: { method: "iban", status: "pending" },
          customer: {
            name: "Test Customer",
            email: "shopper@example.com",
            phone: "+380991234567",
            type: "retail",
          },
          lines: [
            {
              kind: "promo-sets",
              productId: "anti-stress",
              variantId: "promo-anti-stress",
              name: locale === "ua" ? "Набір «Антистрес»" : "“Anti-Stress” Set",
              quantity: 2,
              unitPriceMinor: 785000,
              version: "test",
              items: [],
            },
          ],
          subtotalMinor: 1570000,
          discountMinor: 0,
          totalMinor: 1570000,
          delivery: { method: "branch", city: "Київ", destination: "Test" },
        },
        "created",
      );
      const html =
        message.attachments?.reduce(
          (body, file) =>
            body.replace(
              "cid:" + file.cid,
              "data:" + file.contentType + ";base64," + file.base64,
            ),
          message.html,
        ) ?? message.html;
      await page.setContent(html);
      if (locale === "ua") {
        expect(message.text).toContain(paymentDetails.iban);
        await expect(
          page.getByText(paymentDetails.iban, { exact: true }),
        ).toHaveCount(1);
      }
      for (const width of [320, 360, 393, 430]) {
        await page.setViewportSize({ width, height: 800 });
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBe(width);
      }
    },
  );
