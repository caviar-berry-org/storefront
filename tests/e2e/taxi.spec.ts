import { expect, test } from "@playwright/test";
import { chooseBranch, mockDelivery } from "./delivery-fixture";
import { isolateRequestBudget } from "./client-identity";

for (const locale of ["ua", "en"])
  test(
    "manual taxi address, method drafts and retry in " + locale,
    async ({ page }) => {
      await isolateRequestBudget(page);
      await mockDelivery(page);
      await page.addInitScript(() => {
        sessionStorage.setItem("ucb-loaded", "1");
        sessionStorage.setItem("ucb-pop", "1");
        localStorage.setItem(
          "ucb-cart-v1",
          JSON.stringify([{ variantId: "hybrid-50", quantity: 1 }]),
        );
      });
      const sent: { contact: Record<string, string>; key: string }[] = [];
      let lookups = 0;
      page.on("request", (r) => {
        if (r.url().includes("/api/delivery?")) lookups++;
      });
      await page.route("**/api/checkout", (route) => {
        const request = route.request();
        const contact = request.postDataJSON().contact;
        sent.push({ contact, key: request.headers()["idempotency-key"]! });
        return route.fulfill({
          status: 503,
          json: {
            code:
              contact.delivery === "taxi"
                ? "CHECKOUT_UNAVAILABLE"
                : "DELIVERY_UNAVAILABLE",
          },
        });
      });
      await page.goto("/" + locale);
      await page
        .locator("#hdr")
        .getByRole("button", { name: /Cart|Кошик/ })
        .click();
      const cart = page.locator("#cart"),
        ck = page.locator("#checkout");
      const enabled = process.env.TAXI_DELIVERY_ENABLED === "true";
      await expect(cart.locator(".totals")).toContainText(
        enabled ? /таксі|taxi/i : /Нової пошти|Nova Poshta/,
      );
      await cart.locator(".cart-foot > button.btn--block").click();
      const method = (value: string) =>
        ck.locator('input[name=delivery][value="' + value + '"]');
      const field = (key: string) => ck.locator("#checkout-" + key);
      await expect(ck.locator("input[name=delivery]")).toHaveCount(
        enabled ? 3 : 2,
      );
      if (!enabled) {
        await expect(method("taxi")).toHaveCount(0);
        return;
      }
      await field("name").fill("Test Buyer");
      await field("email").fill("buyer@example.com");
      await field("phone").fill("098 111 22 33");
      await chooseBranch(ck);
      await ck.getByRole("checkbox").check();
      await method("courier").check();
      await field("street").fill("Test");
      await ck.getByRole("option", { name: "Test Street" }).click();
      await field("house").fill("19");
      const submit = ck.locator("button[type=submit]");
      await submit.click();
      await expect(ck.getByRole("alert")).toContainText(
        /Нову пошту|Nova Poshta/i,
      );
      expect(sent[0]!.contact).not.toHaveProperty("branchRef");
      await method("taxi").check();
      const count = lookups;
      await expect(field("city")).toHaveValue("");
      await expect(field("city")).toHaveAttribute(
        "autocomplete",
        "address-level2",
      );
      await expect(field("address")).toHaveAttribute(
        "autocomplete",
        "address-line1",
      );
      await expect(field("taxiDetails")).toHaveAttribute(
        "autocomplete",
        "address-line2",
      );
      await submit.click({ force: true });
      await expect(field("city")).toBeFocused();
      await expect(field("address")).toHaveAttribute("aria-invalid", "true");
      await field("city").fill("Біла Церква");
      await field("address").fill("Test 7");
      await field("taxiDetails").fill("кв. 4");
      await field("comment").fill("Call first");
      await method("branch").check();
      await expect(field("address")).toHaveValue("Branch 1");
      await method("courier").check();
      await expect(field("house")).toHaveValue("19");
      await method("taxi").check();
      await expect(field("city")).toHaveValue("Біла Церква");
      await expect(field("address")).toHaveValue("Test 7");
      await expect(field("taxiDetails")).toHaveValue("кв. 4");
      for (let n = 2; n <= 3; n++) {
        await submit.click();
        await expect(ck.getByRole("alert")).toBeVisible();
        expect(sent.length).toBe(n);
        await expect(field("comment")).toHaveValue("Call first");
      }
      expect(lookups).toEqual(count);
      expect(sent[1]!.key).toBe(sent[2]!.key);
      expect(sent[1]!.key).not.toBe(sent[0]!.key);
      expect(Object.keys(sent[1]!.contact).sort()).toEqual([
        "address",
        "city",
        "comment",
        "consent",
        "delivery",
        "email",
        "name",
        "payment",
        "phone",
        "taxiDetails",
      ]);
      expect(
        await page.evaluate(() => JSON.stringify(localStorage)),
      ).not.toMatch(/Церква|Test 7|Call first|buyer@example/);
      await method("branch").check();
      await submit.click();
      await expect(ck.getByRole("alert")).toContainText(
        /Нову пошту|Nova Poshta/i,
      );
      expect(sent.at(-1)!.contact).not.toHaveProperty("taxiDetails");
      expect(sent.at(-1)!.contact).not.toHaveProperty("house");
    },
  );
