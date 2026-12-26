import { serverModule } from "../helpers/server-module.ts";
import test from "node:test";
import assert from "node:assert/strict";
import {
  christmasSets,
  christmasCampaign,
} from "../../src/content/christmas-sets.ts";
import { newYearSets } from "../../src/content/new-year-sets.ts";
import { promoSetViews } from "../../src/domain/promo-sets.ts";
import {
  cartLine,
  cartSet,
  cartSummary,
  restoreCart,
  changeQuantity,
  packDemand,
  lineLimit,
  quantityLimit,
  validCartItems,
} from "../../src/domain/cart.ts";
import { promotionEligibleSubtotal } from "../../src/domain/promotion.ts";
import { initialCaviar } from "../../src/lib/catalog-fixtures.ts";
import { productView } from "../../src/domain/managed-catalog.ts";
import { findVariant, isVariantAvailable } from "../../src/domain/catalog.ts";

function catalogue(offers = christmasSets) {
  const products = initialCaviar().map(({ data }) => ({
    ...data.copy.ua,
    variants: data.copy.ua.variants.map((v) => ({
      ...v,
      available: true,
      stockQuantity: 100,
    })),
  }));
  const sets = promoSetViews(offers, christmasCampaign.id, products, "ua").map(
    cartSet,
  );
  assert.equal(sets.length, 4);
  return { products, sets, boss: sets[2]!, company: sets[3]! };
}
test("sets keep one price per line and share pack limits in both directions", () => {
  const { products, sets, boss, company } = catalogue();
  const add = (id: string, quantity: number) => ({ variantId: id, quantity });
  const lines = [cartLine(boss, 1), cartLine(company, 2), add("trout-500", 1)];
  assert.equal(packDemand(lines, sets).get("trout-500"), 7);
  assert.equal(packDemand(lines, sets).get("trout-200"), 10);
  const pack = findVariant(products, "trout-500")!.variant;
  pack.stockQuantity = 7;
  assert.equal(cartSummary(lines, products, sets).canCheckout, true);
  for (const line of lines) {
    assert.equal(
      lineLimit(line.variantId, lines, products, sets),
      line.quantity,
    );
    assert.deepEqual(
      changeQuantity(lines, line.variantId, line.quantity + 1, products, sets),
      lines,
    );
  }
  pack.stockQuantity = 6;
  assert.equal(cartSummary(lines, products, sets).unavailable.length, 3);
  pack.stockQuantity = 0;
  assert.equal(
    changeQuantity(lines, company.variantId, 1, products, sets)[1]?.quantity,
    1,
  );
  assert.equal(
    changeQuantity(lines, boss.variantId, 0, products, sets).length,
    2,
  );
});
test("set limits and the exact money boundary apply before discounts", () => {
  const { products, sets, boss } = catalogue();
  assert.deepEqual(
    sets.map((s) => Math.floor(10_000_000 / s.priceMinor)),
    [20, 12, 6, 6],
  );
  const id = "premium-100",
    pack = findVariant(products, id)!.variant;
  pack.priceMinor = 465000;
  const lines = [cartLine(boss, 6), { variantId: id, quantity: 1 }];
  assert.equal(cartSummary(lines, products, sets).subtotalMinor, 9795000);
  assert.deepEqual(changeQuantity(lines, id, 2, products, sets), lines);
  assert.equal(
    promotionEligibleSubtotal(lines, products, { code: "OPEN", percent: 20 }),
    465000,
  );
  assert.equal(
    promotionEligibleSubtotal([lines[0]!], products, {
      code: "OPEN",
      percent: 20,
    }),
    0,
  );
  pack.priceMinor = 670000;
  assert.equal(cartSummary(lines, products, sets).canCheckout, true);
  pack.priceMinor++;
  assert.equal(cartSummary(lines, products, sets).overLimit, true);
});
test("storage retains offer expectations, never silently replaces a composition or accepts a forged line", () => {
  const { products, sets, boss } = catalogue();
  const line = cartLine(boss, 1);
  assert.deepEqual(restoreCart([{ ...line, email: "private" }], products), [
    line,
  ]);
  assert.deepEqual(cartSummary([line], products, []).unavailable, [
    line.variantId,
  ]);
  for (const stale of [
    { ...line, version: "old" },
    { ...line, priceMinor: 1 },
    { variantId: line.variantId, quantity: 1 },
  ])
    assert.equal(cartSummary([stale], products, sets).canCheckout, false);
  for (const invalid of [
    [line, line],
    [{ ...line, quantity: 0 }],
    [{ ...line, quantity: 100 }],
    [{ ...line, kind: "caviar" }],
    [{ ...line, priceMinor: -1 }],
  ])
    assert.equal(validCartItems(invalid), false);
  assert.equal(validCartItems([line]), true);
});

test("mixed cart API validates server stock, version, quantity and the whole subtotal", async () => {
  const { products, sets, boss } = catalogue();
  const { POST } = serverModule<
    typeof import("../../src/app/api/cart/variant/route.ts")
  >("src/app/api/cart/variant/route.ts", {
    "@/lib/server/catalog/storefront": {
      storefrontCaviar: async () => products,
    },
    "@/lib/server/catalog/promo-sets": { cartPromoSets: async () => sets },
  });
  const request = (target: unknown, items: unknown = []) =>
    POST(
      new Request("http://localhost/api/cart/variant", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          origin: "http://localhost",
        },
        body: JSON.stringify({
          variantId: boss.variantId,
          productId: boss.id,
          items,
          target,
        }),
      }),
    );
  const line = cartLine(boss, 6);
  assert.equal((await request({ ...line, version: "old" })).status, 409);
  assert.equal((await request({ ...line, priceMinor: 5 })).status, 409);
  assert.equal((await request({ ...line, quantity: 0 })).status, 422);
  assert.equal((await request(line, [line, line])).status, 422);
  const jar = { variantId: "premium-100", quantity: 2 };
  const result = await (await request(line, [jar])).json();
  assert.equal(result.overLimit, true);
  assert.equal(result.snapshot.length, 4);
  findVariant(products, jar.variantId)!.variant.stockQuantity = 7;
  const shared = await (await request(line, [jar])).json();
  assert.equal(shared.limit, 5);
  assert.deepEqual(shared.unavailable, [jar.variantId, line.variantId]);
  sets.length = 0;
  assert.equal((await request(line)).status, 409);
});

test("an old cart request closes exactly at Kyiv midnight and uses one inventory projection", async (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: Date.parse("2027-01-14T21:59:59Z"),
  });
  const { products, boss } = catalogue(newYearSets);
  let reads = 0;
  const { POST } = serverModule<
    typeof import("../../src/app/api/cart/variant/route.ts")
  >("src/app/api/cart/variant/route.ts", {
    "@/lib/server/catalog/storefront": {
      storefrontCaviar: async () => {
        reads++;
        return products;
      },
    },
    "./storefront": { managedCatalogEnabled: () => false },
    "./promo-enabled": { promoEnabled: () => true },
    "next/cache": { unstable_cache: (fn: unknown) => fn },
  });
  const add = (target = boss, offer = target) =>
    POST(
      new Request("http://localhost/api/cart/variant", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          origin: "http://localhost",
        },
        body: JSON.stringify({
          variantId: offer.variantId,
          productId: offer.id,
          items: [],
          target: cartLine(target, 1),
        }),
      }),
    );
  const accepted = await add();
  assert.equal(accepted.status, 200);
  assert.equal(reads, 1);
  const archived = catalogue().boss;
  const missing = await add(archived);
  assert.equal(missing.status, 409);
  assert.deepEqual((await missing.json()).changed, [archived.variantId]);
  assert.equal((await add(archived, boss)).status, 422);
  assert.equal((await add({ ...boss, version: archived.version })).status, 409);
  t.mock.timers.tick(1000);
  const closed = await add();
  assert.equal(closed.status, 409);
  assert.deepEqual((await closed.json()).changed, [boss.variantId]);
});

test("the manual set restriction survives the cart projection even with 100 jars of each size", () => {
  const { products } = catalogue();
  const records = structuredClone(christmasSets);
  const record = records.find((r) => r.id === "good-company")!;
  record.data.manualOutOfStock = true;
  for (const locale of ["ua", "en"] as const) {
    const views = promoSetViews(
      records,
      christmasCampaign.id,
      products,
      locale,
    );
    const view = views.find((v) => v.id === record.id)!;
    assert.equal(view.stockQuantity, 0);
    const sets = views.map(cartSet);
    const line = cartLine(view, 1);
    assert.equal(lineLimit(view.variantId, [], products, sets), 0);
    assert.deepEqual(changeQuantity([], view.variantId, 1, products, sets), []);
    assert.deepEqual(cartSummary([line], products, sets).unavailable, [
      view.variantId,
    ]);
    assert.ok(lineLimit("trout-500", [], products, sets) > 0);
    assert.ok(lineLimit("promo-anti-stress", [], products, sets) > 0);
  }
});

test("a paused product stays unavailable individually after a set refreshes shared stock", () => {
  const records = structuredClone(initialCaviar());
  const offers = structuredClone(christmasSets);
  const pausedSet = offers.find((row) => row.id === "good-company")!;
  pausedSet.data.manualOutOfStock = true;
  for (const row of records) {
    if (row.id === "trout") {
      row.data.manualOutOfStock = true;
      row.data.expectedRestockOn = "2026-12-23";
    }
    for (const pack of Object.values(row.data.stock)) {
      pack.quantity = 5;
      pack.reserved = 2;
    }
  }
  const { cartSnapshot } = serverModule<
    typeof import("../../src/lib/server/catalog/cart-snapshot.ts")
  >("src/lib/server/catalog/cart-snapshot.ts", {});
  for (const locale of ["ua", "en"] as const) {
    const products = records.map((row) =>
      productView(row.data, locale, "2026-12-17", true),
    );
    assert.equal(
      products.find((row) => row.id === "trout")?.expectedRestockOn,
      "2026-12-23",
    );
    delete pausedSet.data.expectedRestockOn;
    assert.ok(
      promoSetViews(offers, christmasCampaign.id, products, locale).every(
        (row) => !row.expectedRestockOn,
      ),
    );
    pausedSet.data.expectedRestockOn = "2026-12-28";
    const sets = promoSetViews(offers, christmasCampaign.id, products, locale);
    assert.deepEqual(
      sets
        .filter((row) => row.expectedRestockOn)
        .map((row) => [row.id, row.expectedRestockOn]),
      [["good-company", "2026-12-28"]],
    );
    assert.deepEqual(
      sets.map((set) => set.stockQuantity),
      [3, 1, 1, 0],
    );
    const lines = sets.slice(0, 3).map((set) => cartLine(set, 1));
    assert.equal(cartSummary(lines, products, sets).canCheckout, true);
    assert.equal(lineLimit("promo-anti-stress", lines, products, sets), 1);
    const { snapshot } = cartSnapshot(lines, products, sets);
    const trout = snapshot.find((row) => row.id === "trout-200")!;
    assert.equal(trout.limit, 3);
    assert.equal(trout.manualOutOfStock, true);
    for (const variant of products.find((product) => product.id === "trout")!
      .variants) {
      assert.equal(isVariantAvailable(variant), false);
      assert.equal(quantityLimit(variant), 0);
      assert.equal(lineLimit(variant.id, [], products, sets), 0);
      assert.equal(
        cartSummary([{ variantId: variant.id, quantity: 1 }], products, sets)
          .canCheckout,
        false,
      );
    }
  }
});
