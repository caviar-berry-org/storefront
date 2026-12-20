import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import {
  christmasCampaign as campaign,
  christmasSets,
} from "../../src/content/christmas-sets.ts";
import { promoSetViews } from "../../src/domain/promo-sets.ts";
import { initialCaviar } from "../../src/lib/catalog-fixtures.ts";
import {
  googleMerchantFeed,
  googleMerchantSets,
} from "../../src/lib/google-merchant-feed.ts";
import { serverModule } from "../helpers/server-module.ts";

const origin = "https://caviar.net.ua";
const products = initialCaviar().map(({ data }) => ({
  ...data.copy.ua,
  variants: data.copy.ua.variants.map((v) => ({
    ...v,
    available: true,
    manualOutOfStock: v.id.startsWith("trout-"),
    stockQuantity: 20,
  })),
}));
const sets = promoSetViews(
  christmasSets.map((row) => ({
    ...row,
    data: { ...row.data, manualOutOfStock: row.id === "good-company" },
  })),
  campaign.id,
  products,
  "ua",
);

test("Merchant keeps jar photos specific to each pack and adds reviewed serving views", () => {
  const feed = googleMerchantFeed(origin, products);
  const entries = feed.split("<item>").slice(1);
  assert.equal(entries.length, 11);
  for (const entry of entries) {
    const id = entry.match(/<g:id>(.*?)<\/g:id>/)![1]!;
    const [product, grams] = id.split("-");
    assert.ok(
      entry.includes(
        "<g:unit_pricing_measure>" + grams + " g</g:unit_pricing_measure>",
      ),
    );
    assert.ok(
      entry.includes(
        "<g:additional_image_link>" +
          origin +
          "/assets/img/catalog/" +
          product +
          "-card.webp",
      ),
    );
    assert.ok(entry.includes("Поживна цінність на 100 г"));
    assert.ok(entry.includes("<g:attribute_name>Смак</g:attribute_name>"));
    assert.match(entry, /Подавайте /);
    assert.doesNotMatch(entry, /Із напоїв/);
    assert.equal(
      entry.includes("detail-extra-1"),
      product === "premium" || product === "sterlet",
    );
    assert.equal(entry.includes("out_of_stock"), product === "trout");
  }
});

test("Merchant exports one orderable offer per set with correct composition, price and Kyiv deadline", async () => {
  const feed = googleMerchantSets(origin, { campaign, sets });
  assert.equal(feed.match(/<item>/g)?.length, 4);
  assert.equal(feed.match(/<g:availability>in_stock/g)?.length, 3);
  assert.match(feed, /300 г ікри, 3 банки/);
  assert.match(feed, /1,25 кг ікри, 5 банок/);
  assert.match(feed, /Перламутрова ложечка/);
  assert.match(feed, /2,5 кг ікри, 12 банок/);
  assert.match(feed, /5 × 200 г/);
  assert.match(feed, /15050.00 UAH<\/g:price>\s*<g:availability>out_of_stock/);
  assert.equal(feed.match(/2027-01-14T22:00Z/g)?.length, 4);
  assert.doesNotMatch(
    feed,
    /g:sale_price|g:availability_date|checkout-test|\/gifts\/|preview-ua/,
  );
  for (const set of sets) {
    assert.ok(feed.includes("<g:id>" + set.variantId + "</g:id>"));
    assert.ok(
      feed.includes("<link>" + origin + "/ua/promo-sets/" + set.id + "</link>"),
    );
    for (const view of ["profile", "top"]) {
      const file = "/assets/img/merchant-sets/" + set.id + "-" + view + ".webp";
      assert.ok(feed.includes(origin + file));
      const { width, height } = await sharp("public" + file).metadata();
      assert.equal(width, 1440);
      assert.equal(height, width);
    }
  }
  const row = christmasSets[0]!;
  const modified = promoSetViews(
    [{ ...row, data: { ...row.data, items: row.data.items.slice(1) } }],
    campaign.id,
    products,
    "ua",
  );
  assert.equal(modified.length, 1);
  assert.doesNotMatch(
    googleMerchantSets(origin, { campaign, sets: modified }),
    /<item>/,
  );
  assert.doesNotMatch(googleMerchantSets(origin, null), /<item>/);
});

test("the seasonal feed skips previews, clears closed campaigns and distinguishes a failed read", async (t) => {
  let reads = 0;
  const load = (production: boolean, fail = false) =>
    serverModule<
      typeof import("../../src/app/feeds/google-merchant-sets-ua.xml/route.ts")
    >("src/app/feeds/google-merchant-sets-ua.xml/route.ts", {
      "@/lib/metadata": { site: { production, url: new URL(origin) } },
      "@/lib/server/catalog/promo-sets": {
        merchantPromoCampaign: async () => {
          reads++;
          if (fail) throw new Error("unavailable");
          return null;
        },
      },
    }).GET();
  assert.equal((await load(false)).status, 404);
  assert.equal(reads, 0);
  const empty = await load(true);
  assert.equal(empty.status, 200);
  assert.equal(empty.headers.get("cache-control"), "no-store");
  assert.doesNotMatch(await empty.text(), /<item>/);
  t.mock.method(console, "error", () => {});
  assert.equal((await load(true, true)).status, 503);
});

test("the published seasonal source follows checkout, visibility, staff pauses and real campaign time", async (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: Date.parse("2027-01-14T21:59:59Z"),
  });
  let enabled = false;
  let calls = 0;
  const api = serverModule<
    typeof import("../../src/lib/server/catalog/promo-sets.ts")
  >("src/lib/server/catalog/promo-sets.ts", {
    "./promo-enabled": {
      promoCheckoutEnabled: () => enabled,
      promoEnabled: () => true,
      localPromoCatalog: () => false,
    },
    "./promo-campaign": {
      readPromoCampaign: async () => {
        calls++;
        return campaign;
      },
      usesLocalPromoSets: () => false,
      promoCampaignOpen: () => Date.now() < Date.parse("2027-01-14T22:00:00Z"),
    },
    "./storefront": { storefrontCaviar: async () => products },
    "next/cache": { unstable_cache: (fn: unknown) => fn },
    "../firestore": {
      firebaseAdminDatabase: () => ({
        collection: () => ({
          orderBy: () => ({
            get: async () => ({
              docs: christmasSets.map((row) => ({
                id: row.id,
                data: () => ({
                  ...row,
                  published: row.id !== "big-boss",
                  data: {
                    ...row.data,
                    manualOutOfStock: row.id === "good-company",
                  },
                }),
              })),
            }),
          }),
        }),
      }),
    },
  });
  assert.equal(await api.merchantPromoCampaign(), null);
  assert.equal(calls, 0);
  enabled = true;
  const feed = googleMerchantSets(origin, await api.merchantPromoCampaign());
  assert.equal(feed.match(/<item>/g)?.length, 3);
  assert.doesNotMatch(feed, /promo-big-boss/);
  assert.equal(feed.match(/>out_of_stock</g)?.length, 1);
  t.mock.timers.tick(1000);
  assert.equal(await api.merchantPromoCampaign(), null);
});
