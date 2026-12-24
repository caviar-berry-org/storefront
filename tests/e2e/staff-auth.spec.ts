import { expect, test } from "@playwright/test";
import { staffCopy } from "../../src/i18n/staff-uk";

test("Google loader failures never masquerade as a staff denial", async ({
  page,
}) => {
  const copy = staffCopy.signIn;
  let loads = 0;
  let sessions = 0;
  await page.route("**/api/auth/session", (route) => {
    sessions++;
    return route.abort();
  });
  await page.route("https://apis.google.com/js/api.js*", (route) => {
    loads++;
    return route.abort("blockedbyclient");
  });
  const response = await page.goto("/sign-in");
  const configured = (await response!.text()).includes("authDomain");
  const button = page.getByRole("button", { name: copy.action });
  await button.click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(
    configured ? copy.loadFailed : copy.unavailable,
  );
  await expect(button).toBeEnabled();
  await expect(page.getByRole("button", { name: copy.redirect })).toHaveCount(
    0,
  );
  expect(loads).toBe(configured ? 2 : 0);
  expect(sessions).toBe(0);
});

test("only the same-origin Firebase iframe can be framed", async ({
  request,
}) => {
  for (const path of ["/__/auth/iframe", "/__/auth/handler", "/sign-in"]) {
    const response = await request.get(path + "?redirectUrl=invalid");
    expect(response.status()).toBe(path === "/sign-in" ? 200 : 404);
    expect(response.headers()["x-frame-options"]).toBe(
      path === "/__/auth/iframe" ? "SAMEORIGIN" : "DENY",
    );
    expect(response.headers()["cache-control"]).toContain("no-store");
    expect(response.headers()["x-robots-tag"]).toContain("noindex");
  }
});

test("staff access fails closed without a valid server session", async ({
  request,
}) => {
  for (const path of [
    "/admin",
    "/admin/orders",
    "/admin/orders/demo-order-01-01",
    "/admin/customers",
    "/admin/customers/demo-customer-01",
    "/admin/products/inventory",
    "/admin/products/archive",
    "/admin/settings/team",
    "/admin/unknown",
  ]) {
    const admin = await request.get(path, {
      maxRedirects: 0,
      headers: {
        Cookie: "caviar_dev_session=forged; __Host-caviar_session=forged",
      },
    });
    expect(admin.status(), path).toBe(307);
    expect(admin.headers().location).toBe("/sign-in");
    expect(admin.headers()["cache-control"]).toContain("no-store");
    expect(admin.headers()["x-robots-tag"]).toContain("noindex");
  }

  // Export route handlers answer directly, so they refuse instead of redirecting.
  for (const path of [
    "/admin/orders/export",
    "/admin/customers/export",
    "/admin/promotions/export",
  ]) {
    const download = await request.get(path, {
      maxRedirects: 0,
      headers: {
        Cookie: "caviar_dev_session=forged; __Host-caviar_session=forged",
      },
    });
    expect(download.status(), path).toBe(401);
    // A refusal carries no body, so an absent type is the pass.
    expect(download.headers()["content-type"] ?? "").not.toContain(
      "spreadsheet",
    );
  }

  const signIn = await request.get("/sign-in");
  expect(signIn.status()).toBe(200);
  expect(signIn.headers()["cache-control"]).toContain("no-store");
  const page = await signIn.text();
  expect(page).toContain("<title>Вхід</title>");
  expect(page).toContain("noindex");

  const session = await request.post("/api/auth/session", {
    headers: { Origin: "https://cross-origin.invalid" },
    data: { idToken: "not-a-token" },
  });
  expect([403, 503]).toContain(session.status());
  expect(session.headers()["set-cookie"]).toBeUndefined();
});
