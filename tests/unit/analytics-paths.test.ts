import assert from "node:assert/strict";
import test from "node:test";
import { publicAnalyticsPaths } from "../../src/lib/analytics-paths.ts";

for (const locale of ["ua", "en"] as const) {
  test(`GA4 allows only published gift and current campaign paths in ${locale}`, () => {
    const products = [
      { id: "premium", slug: "premium" },
      { id: "checkout-test", slug: "test" },
    ];
    const gifts = [{ key: "tasting" }, { key: "../order/private" }];
    const regular = publicAnalyticsPaths(locale, products, gifts);
    const active = publicAnalyticsPaths(locale, products, gifts, [
      { id: "christmas" },
      { id: "unknown?email=private" },
    ]);
    const prefix = `/${locale}/`;
    assert.ok(regular.includes(prefix + "products/premium"));
    assert.ok(regular.includes(prefix + "gifts/tasting"));
    assert.ok(regular.some((path) => path.startsWith(prefix + "journal/")));
    assert.ok(!regular.some((path) => path.includes("/promo-sets/")));
    assert.deepEqual(
      active.filter((path) => !regular.includes(path)),
      [prefix + "promo-sets/christmas"],
    );
    assert.ok(!active.includes(prefix + "products/test"));
    assert.ok(!active.includes(prefix + "gifts/unknown"));
    assert.ok(!active.some((path) => path.includes("/order/")));
  });
}
