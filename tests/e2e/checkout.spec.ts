import { chooseBranch, mockDelivery } from "./delivery-fixture";
import { isolateRequestBudget } from "./client-identity";
import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await isolateRequestBudget(page);
  await mockDelivery(page);
  await page.route("**/api/promotions/validate", (route) =>
    route.fulfill({
      json: { code: "UCB10", percent: 10, excludedProductIds: ["trout"] },
    }),
  );
  await page.addInitScript(() => {
    sessionStorage.setItem("ucb-loaded", "1");
    sessionStorage.setItem("ucb-pop", "1");
    if (!localStorage.getItem("ucb-cart-v1"))
      localStorage.setItem(
        "ucb-cart-v1",
        JSON.stringify([{ variantId: "hybrid-50", quantity: 1 }]),
      );
  });
});

test("applies and removes a verified promotion across cart, checkout and reload", async ({
  page,
}) => {
  await page.goto("/ua");
  const cartButton = page
    .locator("#hdr")
    .getByRole("button", { name: /Кошик/ });
  const cart = page.locator("#cart");
  await cartButton.click();
  const code = cart.getByRole("textbox", { name: "Промокод" });
  const apply = cart.getByRole("button", { name: "Застосувати промокод" });
  const status = cart.locator("#promo-status");
  await apply.click();
  await expect(status).toHaveText("Введіть промокод.");
  await code.fill(" ucb10 ");
  await apply.click();
  await expect(status).toContainText("Промокод успішно застосовано: −10%.");
  await expect(cart.locator(".grand")).toContainText(/1\s980/);

  await expect(code).toHaveAttribute("readonly", "");
  await expect(apply).toBeDisabled();

  await cart.locator(".cart-foot > button.btn--block").click();
  const checkout = page.locator("#checkout");
  await expect(checkout.locator(".grand")).toContainText(/1\s980/);
  await checkout.getByRole("button", { name: /До кошика/ }).click();
  await expect(code).toHaveValue("UCB10");
  await cart.getByRole("button", { name: "Збільшити кількість" }).click();
  await expect(cart.locator(".grand")).toContainText(/3\s960/);
  await page.reload();
  await cartButton.click();
  await expect(status).toContainText("Промокод успішно застосовано");
  await expect(cart.locator(".grand")).toContainText(/3\s960/);
  await page.keyboard.press("Escape");
  await expect(cart).toHaveCount(0);
  if ((page.viewportSize()?.width ?? 0) <= 1180)
    await page.locator("#hdr").getByRole("button", { name: "Меню" }).click();
  await page
    .getByRole("group", { name: "Мова" })
    .getByRole("link", { name: "EN" })
    .click();
  await page.locator("#hdr").getByRole("button", { name: /Cart/ }).click();
  await expect(status).toContainText("Promo code successfully applied");
  await expect(cart.locator(".grand")).toContainText("3,960");
  await cart.getByRole("button", { name: "Clear promotion code" }).click();
  await expect(cart.locator(".grand")).toContainText("4,400");
  await expect(cart.getByRole("textbox", { name: "Promo code" })).toBeFocused();
});

test("English checkout validates delivery, preserves the draft, and handles API failures and redirects", async ({
  page,
}) => {
  await page.goto("/en");
  const cart = page.locator("#cart");
  const checkout = page.locator("#checkout");
  await page.locator("#hdr").getByRole("button", { name: /Cart/ }).click();
  await cart.getByRole("button", { name: "Place order" }).click();
  const submit = checkout.locator("button[type=submit]");
  await submit.focus();
  await submit.press("Enter");
  await expect(checkout.getByRole("alert")).toHaveText(
    "Complete the required fields and agree to the processing of your data.",
  );
  await expect(checkout.getByLabel("Full name")).toBeFocused();
  await checkout.getByLabel("Full name").fill("Test Shopper");
  await checkout.getByLabel("Phone number").fill("098 111 22 33");
  await checkout
    .getByLabel("Email", { exact: true })
    .fill("shopper@example.com");
  await chooseBranch(checkout);
  await expect(
    checkout.getByRole("radio", { name: "Parcel locker" }),
  ).toHaveCount(0);
  await checkout
    .getByRole("radio", { name: /^(Nova Poshta · )?Branch$/ })
    .check();

  await checkout.getByRole("radio", { name: "Courier" }).check();
  await checkout.locator("#checkout-street").fill("Test");
  await checkout.getByRole("option", { name: "Test Street" }).click();
  await checkout.locator("#checkout-house").fill("1");
  await checkout
    .getByRole("radio", { name: /^(Nova Poshta · )?Branch$/ })
    .check();
  await expect(checkout.locator("#checkout-address")).toHaveValue("Branch 1");
  await expect(
    checkout.getByRole("link", { name: "Personal data processing" }),
  ).toHaveAttribute("href", "/en/offer#privacy");
  await checkout.getByRole("checkbox").check();
  await expect(
    checkout.getByRole("radio", { name: "Pay online by card" }),
  ).toBeChecked();
  await checkout.getByRole("radio", { name: "Bank transfer" }).check();
  await checkout.getByRole("radio", { name: "Company invoice" }).check();
  await checkout.getByRole("button", { name: /Back to cart/ }).click();
  await cart.getByRole("button", { name: "Place order" }).click();
  await expect(checkout.getByLabel("Email", { exact: true })).toHaveValue(
    "shopper@example.com",
  );
  await expect(
    checkout.getByRole("radio", { name: /^(Nova Poshta · )?Branch$/ }),
  ).toBeChecked();
  await expect(
    checkout.getByRole("radio", { name: "Company invoice" }),
  ).toBeChecked();
  await expect(checkout.locator(".totals")).toContainText(
    "At Nova Poshta rates.",
  );

  const keys: string[] = [];
  let redirected = false;
  await page.route("**/en/unexpected-payment", async (route) => {
    redirected = true;
    await route.abort();
  });
  await page.route("**/api/checkout", async (route) => {
    const request = route.request();
    keys.push(request.headers()["idempotency-key"] ?? "");
    expect(request.headers()["x-storefront-locale"]).toBe("en");
    expect(request.postDataJSON().contact.delivery).toBe("branch");
    expect(request.postDataJSON().contact.payment).toBe("invoice");
    if (keys.length === 1) {
      await route.fulfill({
        status: 422,
        json: {
          code: "INVALID_CONTACT",
          errors: { email: "Check your email address." },
        },
      });
    } else if (keys.length === 2) {
      await route.fulfill({
        status: 307,
        headers: { location: "/en/unexpected-payment" },
      });
    } else if (keys.length === 3) {
      await route.fulfill({
        status: 500,
        contentType: "text/html",
        body: "<p>Internal error</p>",
      });
    } else {
      await route.fulfill({
        status: 503,
        json: { code: "CHECKOUT_UNAVAILABLE" },
      });
    }
  });
  await submit.click();
  await expect(checkout.getByLabel("Email", { exact: true })).toBeFocused();
  await expect(checkout.getByText("Check your email address.")).toBeVisible();
  await checkout.getByLabel("Email", { exact: true }).fill("retry@example.com");
  await submit.click();
  await expect(checkout.getByRole("alert")).toContainText(
    "We didn’t receive a response",
  );
  expect(redirected).toBe(false);
  await submit.click();
  await expect(checkout.getByRole("alert")).toContainText(
    "We could not complete checkout",
  );
  await submit.click();
  await expect(checkout.getByRole("alert")).toContainText(
    "Checkout is temporarily unavailable",
  );
  expect(keys).toHaveLength(4);
  expect(keys[0]).toBeTruthy();
  expect(keys[1]).not.toBe(keys[0]);
  expect(keys[2]).toBe(keys[1]);
  expect(keys[3]).toBe(keys[1]);
  await expect(checkout.getByLabel("Email", { exact: true })).toHaveValue(
    "retry@example.com",
  );
  expect(
    await page.evaluate(() => JSON.stringify([localStorage, sessionStorage])),
  ).not.toContain("@example.com");
  await expect(page).toHaveURL(/\/en$/);
});

test("a refused unpaid order points the buyer to card payment and keeps the draft", async ({
  page,
}) => {
  await page.goto("/en");
  const cart = page.locator("#cart");
  const checkout = page.locator("#checkout");
  await page.locator("#hdr").getByRole("button", { name: /Cart/ }).click();
  await cart.getByRole("button", { name: "Place order" }).click();
  await checkout.getByLabel("Full name").fill("Test Shopper");
  await checkout.getByLabel("Phone number").fill("098 111 22 33");
  await checkout
    .getByLabel("Email", { exact: true })
    .fill("shopper@example.com");
  await chooseBranch(checkout);
  await checkout.getByRole("checkbox").check();
  await checkout.getByRole("radio", { name: "Bank transfer" }).check();
  // The server's shape for both unpaid-order limits: a field error on payment.
  const refusal =
    "Bank transfer and company invoice are not available for this order right now.";
  const payments: string[] = [];
  await page.route("**/api/checkout", async (route) => {
    payments.push(route.request().postDataJSON().contact.payment);
    await route.fulfill({
      status: 422,
      json: {
        code: "INVALID_CONTACT",
        errors: { payment: `${refusal} Choose online card payment.` },
      },
    });
  });
  await checkout.locator("button[type=submit]").click();
  const card = checkout.getByRole("radio", { name: "Pay online by card" });
  await expect(card).toBeFocused();
  await expect(checkout.locator("#hint-payment")).toContainText(refusal);
  await expect(card).toHaveAttribute("aria-describedby", "hint-payment");
  await card.check();
  // FormFeedback keeps the last text while it collapses, so "cleared" means the
  // wrapper is closed and the radio no longer points at it, not an empty node.
  await expect(
    checkout
      .locator(".form-feedback")
      .filter({ has: page.locator("#hint-payment") }),
  ).toHaveAttribute("data-visible", "false");
  await expect(card).not.toHaveAttribute("aria-describedby", /.+/);
  await expect(checkout.getByLabel("Email", { exact: true })).toHaveValue(
    "shopper@example.com",
  );
  expect(payments).toEqual(["transfer"]);
});

test("undo preserves the line and timeout removes it without touching the other items", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "ucb-cart-v1",
      JSON.stringify([
        { variantId: "hybrid-50", quantity: 1 },
        { variantId: "premium-50", quantity: 1 },
      ]),
    );
  });
  await page.goto("/ua");
  await page.locator("#hdr").getByRole("button", { name: /Кошик/ }).click();
  const cart = page.locator("#cart");
  const rows = cart.locator(".ci");
  const remove = rows
    .first()
    .getByRole("button", { name: /Видалити з кошика/ });
  await remove.click();
  const undo = rows.first().getByRole("button", { name: "Повернути" });
  await expect(undo).toBeFocused();
  await expect(
    cart.getByRole("button", { name: "Оформити замовлення" }),
  ).toBeDisabled();
  await undo.click();
  await expect(rows).toHaveCount(2);
  await expect(remove).toBeFocused();
  await remove.click();
  await expect(rows).toHaveCount(1, { timeout: 7000 });
  await expect(rows.first()).toContainText("Premium");
  await expect(
    cart.getByRole("button", { name: "Оформити замовлення" }),
  ).toBeEnabled();
});

for (const locale of ["ua", "en"] as const) {
  test(`Nova Poshta outage preserves the checkout and retry key in ${locale}`, async ({
    page,
  }) => {
    const english = locale === "en";
    const checkout = page.locator("#checkout");
    const completeForm = async () => {
      await page
        .locator("#hdr")
        .getByRole("button", { name: english ? /Cart/ : /Кошик/ })
        .click();
      await page.locator("#cart .cart-foot > button.btn--block").click();
      await checkout.locator("#checkout-name").fill("Test Shopper");
      await checkout.locator("#checkout-phone").fill("098 111 22 33");
      await checkout.locator("#checkout-email").fill("shopper@example.com");
      await chooseBranch(checkout);
      if (english) {
        await checkout.getByRole("radio", { name: "Courier" }).check();
        await checkout.locator("#checkout-street").fill("Test");
        await checkout.getByRole("option", { name: "Test Street" }).click();
        await checkout.locator("#checkout-house").fill("12");
      }
      await checkout.getByRole("checkbox").check();
    };
    await page.goto("/" + locale);
    await completeForm();
    const keys: string[] = [];
    await page.route("**/api/checkout", async (route) => {
      keys.push(route.request().headers()["idempotency-key"] ?? "");
      await route.fulfill({
        status: 503,
        json: { code: "DELIVERY_UNAVAILABLE" },
      });
    });
    const message = english
      ? "We couldn’t confirm delivery with Nova Poshta."
      : "Не вдалося підтвердити доставку через Нову пошту.";
    for (const count of [1, 2]) {
      await checkout.locator("button[type=submit]").click();
      await expect(checkout.getByRole("alert")).toContainText(message);
      await expect.poll(() => keys.length).toBe(count);
      await expect(checkout.locator("#checkout-email")).toHaveValue(
        "shopper@example.com",
      );
      await expect(
        checkout.locator(english ? "#checkout-house" : "#checkout-address"),
      ).toHaveValue(english ? "12" : "Branch 1");
    }
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
    await page.reload();
    await completeForm();
    await checkout.locator("button[type=submit]").click();
    await expect(checkout.getByRole("alert")).toContainText(message);
    expect(keys).toHaveLength(3);
    expect(keys[2]).toBeTruthy();
    expect(keys[2]).not.toBe(keys[0]);
  });
}

for (const locale of ["ua", "en"]) {
  test(
    "checkout updates the holiday notice across Kyiv midnight in " + locale,
    async ({ page }) => {
      await page.clock.install({ time: new Date("2027-12-28T21:58:00Z") });
      await page.goto("/" + locale);
      await page
        .locator("#hdr")
        .getByRole("button", { name: /Кошик|Cart/ })
        .click();
      await page.locator("#cart .cart-foot > button.btn--block").click();
      const checkout = page.locator("#checkout");
      const notice = checkout.getByRole("note");
      const name = checkout.locator("#checkout-name");
      await name.fill("Anna");
      await expect(notice).toHaveCount(0);
      await page.clock.fastForward(120000);
      await expect(notice).toHaveText(
        locale === "ua"
          ? "31 грудня та 1 січня замовлення не обробляємо й не відправляємо."
          : "We don’t process or dispatch orders on 31 December or 1 January.",
      );
      await page.clock.fastForward(4 * 86400000);
      await expect(notice).toHaveCount(0);
      await expect(name).toHaveValue("Anna");
    },
  );
}

test("courier selection survives a retry and a method switch, but never a change of city", async ({
  page,
}) => {
  const city = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
  const other = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
  const ref = "cccccccc-cccc-cccc-cccc-cccccccccccc";
  await page.route("**/api/delivery?**", (route) => {
    const p = new URL(route.request().url()).searchParams;
    const options =
      p.get("kind") === "cities"
        ? [
            { label: "Львів", ref: city },
            { label: "Київ", ref: other },
          ]
        : p.get("kind") === "streets"
          ? [
              {
                label: "вул. Шевченка",
                street: "Шевченка",
                ref: other,
                cityRef: city,
              },
              {
                label: "просп. Шевченка",
                street: "Шевченка",
                ref,
                cityRef: city,
              },
            ]
          : [];
    return route.fulfill({ json: { options } });
  });
  const sent: Record<string, string>[] = [];
  await page.route("**/api/checkout", (route) => {
    sent.push(route.request().postDataJSON().contact);
    return route.fulfill({
      status: 503,
      json: { code: "DELIVERY_UNAVAILABLE" },
    });
  });
  await page.goto("/ua");
  await page.locator("#hdr").getByRole("button", { name: /Кошик/ }).click();
  await page.locator("#cart .cart-foot > button.btn--block").click();
  const checkout = page.locator("#checkout");
  const field = (key: string) => checkout.locator("#checkout-" + key);
  const method = (key: string) =>
    checkout.locator('input[name="delivery"][value="' + key + '"]');
  await method("courier").check();
  await field("name").fill("Test Shopper");
  await field("phone").fill("098 111 22 33");
  await field("email").fill("shopper@example.com");
  await field("city").fill("Льв");
  await checkout.getByRole("option", { name: "Львів" }).click();
  await field("street").fill("Шевч");
  await checkout.getByRole("option", { name: "просп. Шевченка" }).click();
  const details = {
    house: "12-А",
    apartment: "7",
    entrance: "2",
    floor: "4",
    courierComment: "Test 1",
  };
  for (const [key, value] of Object.entries(details))
    await field(key).fill(value);
  await field("comment").fill("Test 2");
  await field("consent").check();
  await method("branch").check();
  await method("courier").check();
  await expect(field("street")).toHaveValue("просп. Шевченка");
  const submit = checkout.locator('button[type="submit"]');
  await submit.click();
  await expect(checkout.getByRole("alert")).toContainText("Нову пошту");
  expect(sent[0]).toMatchObject({
    ...details,
    street: "Шевченка",
    address: "просп. Шевченка",
    streetRef: ref,
    cityRef: city,
  });
  for (const [key, value] of Object.entries(details))
    await expect(field(key)).toHaveValue(value);
  await method("branch").check();
  await field("city").fill("Ки");
  await checkout.getByRole("option", { name: "Київ" }).click();
  await method("courier").check();
  for (const key of ["street", ...Object.keys(details)])
    await expect(field(key)).toHaveValue("");
  await expect(field("comment")).toHaveValue("Test 2");
  await submit.press("Enter");
  await expect(field("street")).toHaveAttribute("aria-invalid", "true");
  expect(sent).toHaveLength(1);
});

for (const delivery of ["branch", "courier"] as const)
  test(`reselecting the same city clears the saved ${delivery} address`, async ({
    page,
  }) => {
    const sent: Record<string, string>[] = [];
    await page.route("**/api/checkout", (route) => {
      sent.push(route.request().postDataJSON().contact);
      return route.fulfill({
        status: 503,
        json: { code: "DELIVERY_UNAVAILABLE" },
      });
    });
    await page.goto("/ua");
    await page.locator("#hdr").getByRole("button", { name: /Кошик/ }).click();
    await page.locator("#cart .cart-foot > button.btn--block").click();
    const form = page.locator("#checkout");
    const field = (key: string) => form.locator("#checkout-" + key);
    const method = (key: string) =>
      form.locator(`input[name="delivery"][value="${key}"]`);
    const choose = (name: string) =>
      form.getByRole("option", { name, exact: true }).click();
    const submit = form.locator('button[type="submit"]');
    await field("name").fill("Test Shopper");
    await field("phone").fill("098 111 22 33");
    await field("email").fill("shopper@example.com");
    await field("comment").fill("Keep this");
    await field("consent").check();
    await chooseBranch(form);
    await method("courier").check();
    await field("street").fill("Test");
    await choose("Test Street");
    await field("house").fill("7");

    const courier = delivery === "courier";
    const address = field(courier ? "street" : "address");
    const other = method(courier ? "branch" : "courier");
    const label = courier ? "Test Street" : "Branch 1";
    await other.check();
    await method(delivery).check();
    await expect(address).toHaveValue(label);
    await other.check();
    await field("city").fill("Ky");
    await choose("Kyiv");
    await method(delivery).check();
    await expect(address).toHaveValue("");
    if (courier) {
      await expect(field("house")).toHaveValue("");
      await field("house").fill("9");
    }
    await submit.press("Enter");
    await expect(address).toHaveAttribute("aria-invalid", "true");
    expect(sent).toHaveLength(0);

    await address.fill(courier ? "Te" : "1");
    await choose(label);
    await submit.click();
    await expect(form.getByRole("alert")).toContainText("Нову пошту");
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      delivery,
      address: label,
      comment: "Keep this",
      ...(courier ? { house: "9" } : {}),
    });
    expect(sent[0]).not.toHaveProperty(courier ? "branchRef" : "streetRef");
  });
