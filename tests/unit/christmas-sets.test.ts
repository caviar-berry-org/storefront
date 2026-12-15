import assert from "node:assert/strict";
import test from "node:test";
import { christmasSets } from "../../src/content/christmas-sets.ts";
import { findVariant } from "../../src/domain/catalog.ts";
import { initialCaviar } from "../../src/lib/catalog-fixtures.ts";
import { locales } from "../../src/i18n/routing.ts";

test("Christmas offers match both catalogues and the agreed prices in kopiyky", () => {
  const expected = [
    ["christmas", 3, 300, 505000, 485000, 20000],
    ["anti-stress", 4, 550, 820000, 785000, 35000],
    ["big-boss", 5, 1250, 1633000, 1555000, 78000],
    ["good-company", 12, 2500, 1573000, 1505000, 68000],
  ];
  for (const locale of locales) {
    const products = initialCaviar().map((row) => row.data.copy[locale]);
    const ids = new Set<string>(),
      photos = new Set<string>();
    const rows = christmasSets.map(({ id, data }) => {
      let jars = 0,
        grams = 0,
        minor = 0;
      for (const { variantId, quantity } of data.items) {
        const pack = findVariant(products, variantId);
        assert.ok(pack?.variant.available);
        assert.equal(
          variantId,
          pack.product.slug + "-" + pack.variant.weightGrams,
        );
        ids.add(variantId);
        jars += quantity;
        grams += pack.variant.weightGrams * quantity;
        minor += pack.variant.priceMinor * quantity;
      }
      assert.equal(minor, data.regularPriceMinor);
      assert.ok(data.name[locale].trim());
      assert.equal(Boolean(data.gift?.[locale]), id === "big-boss");
      assert.deepEqual(
        data.gallery.slice(0, 2).map((p) => p.key),
        ["profile", "top"],
      );
      for (const photo of data.gallery) {
        assert.ok(photo.alt[locale].trim());
        if (photo.key.startsWith("serving-")) photos.add(photo.key);
      }
      return [
        id,
        jars,
        grams,
        data.regularPriceMinor,
        data.priceMinor,
        data.regularPriceMinor - data.priceMinor,
      ];
    });
    assert.deepEqual(rows, expected);
    assert.equal(ids.size, 7);
    assert.equal(photos.size, 8);
  }
});
