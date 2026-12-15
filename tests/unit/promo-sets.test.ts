import assert from "node:assert/strict";
import test from "node:test";
import {
  christmasCampaign,
  christmasSets,
} from "../../src/content/christmas-sets.ts";
import { findVariant } from "../../src/domain/catalog.ts";
import { catalogKinds } from "../../src/domain/managed-catalog.ts";
import {
  campaignActive,
  campaignDeadline,
  promoSetViews,
  type PromoSetRecord,
} from "../../src/domain/promo-sets.ts";
import { initialCaviar } from "../../src/lib/catalog-fixtures.ts";
import { catalogCollections } from "../../src/lib/catalog-collections.ts";
import { serverModule } from "../helpers/server-module.ts";

function productsFor(locale: "ua" | "en" = "ua") {
  return initialCaviar().map(({ data }) => ({
    ...data.copy[locale],
    variants: data.copy[locale].variants.map((v) => ({
      ...v,
      stockQuantity: 20,
    })),
  }));
}
const views = (
  rows: PromoSetRecord[],
  locale: "ua" | "en" = "ua",
  products = productsFor(locale),
) => promoSetViews(rows, christmasCampaign.id, products, locale);

test("Kyiv midnights include the whole final day", () => {
  for (const [instant, active] of [
    ["2026-12-13T21:59:59Z", false],
    ["2026-12-13T22:00:00Z", true],
    ["2027-01-14T21:59:59Z", true],
    ["2027-01-14T22:00:00Z", false],
  ] as const)
    assert.equal(campaignActive(christmasCampaign, new Date(instant)), active);
});

test("zero to four localized records keep jar order, pack links and independent prices", () => {
  for (let size = 0; size <= 4; size++) {
    const rows = christmasSets.slice(0, size).reverse();
    const ua = views(rows),
      en = views(rows, "en");
    assert.deepEqual(
      ua.map((x) => x.jars),
      [3, 4, 5, 12].slice(0, size),
    );
    assert.deepEqual(
      ua.map((x) => x.weightGrams),
      [300, 550, 1250, 2500].slice(0, size),
    );
    assert.deepEqual(
      ua.map((x) => x.savingMinor),
      [20000, 35000, 78000, 68000].slice(0, size),
    );
    assert.deepEqual(
      en.map((x) => x.version),
      ua.map((x) => x.version),
    );
    for (const x of en) {
      const data = rows.find((r) => r.id === x.id)!.data;
      assert.equal(x.name, data.name.en);
      assert.equal(x.gift, data.gift?.en);
      assert.deepEqual(
        x.gallery.map((p) => p.alt),
        data.gallery.map((p) => p.alt.en),
      );
      for (const item of x.items)
        assert.equal(
          item.slug,
          findVariant(productsFor("en"), item.variantId)?.product.slug,
        );
    }
  }
});
test("hidden, draft, unrelated, incomplete and unsafe records leave adjacent offers intact", () => {
  const [first, second] = christmasSets as [
    PromoSetRecord,
    PromoSetRecord,
    ...PromoSetRecord[],
  ];
  const { data } = first;
  for (const bad of [
    { ...first, published: false },
    { ...first, archived: true },
    { ...first, published: undefined },
    ...[
      { campaignId: "old" },
      { name: { ua: "назва", en: " " } },
      { priceMinor: 1.5 },
      { regularPriceMinor: data.priceMinor },
      { gallery: [] },
      { items: [] },
      { items: [...data.items, ...data.items] },
      { items: [{ variantId: "missing", quantity: 1 }] },
      ...[0, -1, 1.2, Number.MAX_SAFE_INTEGER].map((quantity) => ({
        items: [{ variantId: "sterlet-50", quantity }],
      })),
    ].map((fields) => ({ ...first, data: { ...data, ...fields } })),
  ])
    assert.deepEqual(
      views([bad as PromoSetRecord, second]).map((x) => x.id),
      [second.id],
    );
  assert.equal(
    catalogKinds.some((kind) => String(kind) === "promo-sets"),
    false,
  );
});

test("a price change on a jar leaves the offer intact but a changed composition at the same price requires review", () => {
  const original = views(christmasSets)[2]!;
  const rows = structuredClone(christmasSets);
  const products = productsFor();
  const variant = findVariant(products, "premium-100")!.variant;
  variant.priceMinor = 1;
  assert.deepEqual(views(rows, "ua", products)[2], original);
  rows[2]!.data.items[1]!.quantity++;
  const changed = views(rows)[2]!;
  assert.equal(changed.priceMinor, original.priceMinor);
  assert.notEqual(changed.version, original.version);
  delete rows[2]!.data.gift;
  assert.notEqual(views(rows)[2]!.version, changed.version);
});

test("one jar below a shared pack threshold sells out a set while loose stock remains", () => {
  const products = productsFor();
  const pack = findVariant(products, "trout-200")!.variant;
  for (const n of [20, 5, 4, 2, 1, 0]) {
    pack.stockQuantity = n;
    assert.deepEqual(
      views(christmasSets, "ua", products).map((v) => v.stockQuantity),
      [n, Math.floor(n / 2), 10, Math.floor(n / 5)],
    );
  }
  pack.stockQuantity = 20;
  pack.available = false;
  assert.deepEqual(
    views(christmasSets, "ua", products).map((x) => x.stockQuantity),
    [0, 0, 10, 0],
  );
  const missing = products.filter((p) => p.id !== "trout");
  assert.deepEqual(views(christmasSets, "ua", missing), []);
});

test("flag, catalogue and time guard every read, outages never substitute fixtures", async (t) => {
  const start = Date.parse("2026-12-14T12:00:00Z");
  t.mock.timers.enable({ apis: ["Date"], now: start });
  const prior = process.env;
  process.env = {
    ...prior,
    FIREBASE_PROJECT_ID: "caviar-berry-dev",
    PROMO_SETS_LOCAL_CATALOG: "false",
  };
  t.after(() => {
    process.env = prior;
  });
  process.env.APP_ENV = "development";
  process.env.CATALOG_SOURCE = "firestore";
  delete process.env.PROMO_SETS_ENABLED;
  let reads = 0,
    caviar = 0;
  let fetchRows = async () => christmasSets;
  const paths: string[] = [];
  const api = serverModule<
    typeof import("../../src/lib/server/catalog/promo-sets.ts")
  >("src/lib/server/catalog/promo-sets.ts", {
    "next/server": { connection: async () => {} },
    "next/cache": { unstable_cache: (fn: unknown) => fn },
    "./storefront": {
      managedCatalogEnabled: () => process.env.CATALOG_SOURCE === "firestore",
      storefrontCaviar: async () => {
        caviar++;
        return productsFor();
      },
    },
    "../firestore": {
      firebaseAdminDatabase: () => ({
        doc: () => ({ get: async () => ({ data: () => christmasCampaign }) }),
        collection: (path: string) => {
          paths.push(path);
          return {
            orderBy: () => ({
              get: async () => {
                reads++;
                return {
                  docs: (await fetchRows()).map((row) => ({
                    id: row.id,
                    data: () => ({ ...row, id: "ignore" }),
                  })),
                };
              },
            }),
          };
        },
      }),
    },
  });
  assert.deepEqual((await api.storefrontPromoCampaign("ua"))?.sets ?? [], []);
  assert.equal(await api.storefrontPromoSet("en", "big-boss"), undefined);
  process.env.PROMO_SETS_ENABLED = "true";
  process.env.APP_ENV = "production";
  process.env.VERCEL_ENV = "production";
  assert.deepEqual((await api.storefrontPromoCampaign("ua"))?.sets ?? [], []);
  process.env.FIREBASE_PROJECT_ID = "caviar-berry-prod";
  process.env.CATALOG_SOURCE = "";
  assert.equal(await api.storefrontPromoSet("ua", "christmas"), undefined);
  process.env.CATALOG_SOURCE = "firestore";
  process.env.VERCEL_ENV = "preview";
  assert.equal(await api.cartCampaign("ua"), undefined);
  process.env.APP_ENV = "development";
  assert.equal(await api.cartCampaign("ua"), undefined);
  process.env.APP_ENV = "production";
  process.env.VERCEL_ENV = "production";
  delete process.env.PROMO_SETS_ENABLED;
  assert.equal(await api.storefrontPromoCampaign("ua"), null);
  process.env.PROMO_SETS_ENABLED = "true";
  t.mock.timers.setTime(Date.parse("2027-01-14T22:00:00Z"));
  assert.deepEqual((await api.storefrontPromoCampaign("en"))?.sets ?? [], []);
  assert.deepEqual([reads, caviar], [0, 0]);
  t.mock.timers.setTime(start);
  assert.equal(
    (await api.storefrontPromoSet("ua", "big-boss"))?.stockQuantity,
    10,
  );
  assert.deepEqual(paths, [catalogCollections["promo-sets"].published]);
  fetchRows = async () => [];
  assert.deepEqual((await api.storefrontPromoCampaign("en"))?.sets ?? [], []);
  assert.equal(caviar, 1);
  fetchRows = async () => {
    throw new Error("private diagnostic");
  };
  const log = t.mock.method(console, "error", () => {});
  assert.deepEqual((await api.storefrontPromoCampaign("ua"))?.sets ?? [], []);
  assert.deepEqual(
    log.mock.calls.map((c) => c.arguments),
    [["[catalog] promo-sets unavailable"]],
  );
  fetchRows = async () =>
    christmasSets.map((row) => ({ ...row, published: row.id !== "big-boss" }));
  assert.equal(await api.storefrontPromoSet("en", "big-boss"), undefined);
  assert.equal(
    ((await api.storefrontPromoCampaign("ua"))?.sets ?? []).length,
    3,
  );
  fetchRows = async () => {
    t.mock.timers.setTime(Date.parse("2027-01-14T22:00:00Z"));
    return christmasSets;
  };
  assert.deepEqual((await api.storefrontPromoCampaign("ua"))?.sets ?? [], []);
  t.mock.timers.setTime(start);
  process.env.APP_ENV = "development";
  process.env.FIREBASE_PROJECT_ID = "caviar-berry-dev";
  process.env.VERCEL_ENV = "preview";
  process.env.CATALOG_SOURCE = "";
  assert.equal(
    ((await api.storefrontPromoCampaign("en"))?.sets ?? []).length,
    4,
  );
  assert.equal(reads, 6);
});

test("a reusable profile is checked against each composition for 1–12 visible cards", async () => {
  const { matchesProfile } =
    await import("../../src/content/promo-profiles.ts");
  for (let n = 1; n <= 12; n++) {
    const records = Array.from({ length: n }, (_, i) => {
      const row = christmasSets[i % 4]!;
      return {
        ...row,
        id: "summer-" + i,
        data: { ...row.data, profileId: row.id },
      };
    });
    const projected = views(records);
    assert.equal(projected.filter(matchesProfile).length, n);
    assert.equal(
      matchesProfile({ ...projected[0]!, profileId: "good-company" }),
      false,
    );
  }
  const products = productsFor();
  findVariant(products, "trout-200")!.variant.stockQuantity = 4;
  const cards = views(christmasSets, "ua", products);
  assert.deepEqual(
    cards.map((x) => x.stockQuantity),
    [4, 2, 10, 0],
  );
  assert.deepEqual(
    cards[3]!.items.map((x) => x.missing),
    [0, 1, 0],
  );
});

test("countdown closes at Kyiv midnight in winter and summer", () => {
  for (const [day, utc] of [
    ["2027-01-14", "2027-01-14T22:00:00Z"],
    ["2026-07-04", "2026-07-04T21:00:00Z"],
  ] as const) {
    const end = campaignDeadline(day);
    assert.equal(end, Date.parse(utc));
    const period = { startsOn: day, endsOn: day };
    assert.ok(campaignActive(period, new Date(end - 1)));
    assert.ok(!campaignActive(period, new Date(end)));
  }
});

test("both camera angles show the exact jar multiset and a single profile is valid", async () => {
  const { overhead, layouts, matchesProfile } =
    await import("../../src/content/promo-profiles.ts");
  for (const set of views(christmasSets)) {
    const expected = set.items
      .flatMap((item) => Array(item.quantity).fill(item.variantId))
      .sort();
    for (const layout of [layouts, overhead]) {
      assert.deepEqual(
        layout[set.profileId!]!.map(([id]) => id).sort(),
        expected,
      );
    }
  }
  const row = structuredClone(christmasSets[0]!);
  row.data.gallery = row.data.gallery.slice(0, 1);
  const first = views([row])[0]!;
  assert.equal(first.gallery.length, 1);
  assert.ok(matchesProfile(first));
});

test("hidden rows avoid inventory reads and invalid photos fail closed", async (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: Date.parse("2026-12-20T10:00:00Z"),
  });
  const prior = process.env;
  process.env = {
    ...prior,
    APP_ENV: "development",
    PROMO_SETS_ENABLED: "true",
    CATALOG_SOURCE: "firestore",
    PROMO_SETS_LOCAL_CATALOG: "false",
  };
  t.after(() => {
    process.env = prior;
  });
  let reads = 0;
  const api = serverModule<
    typeof import("../../src/lib/server/catalog/promo-sets.ts")
  >("src/lib/server/catalog/promo-sets.ts", {
    "next/server": { connection: async () => {} },
    "next/cache": { unstable_cache: (fn: unknown) => fn },
    "./storefront": {
      managedCatalogEnabled: () => true,
      freshCaviar: async () => {
        reads++;
        return productsFor();
      },
    },
    "../firestore": {
      firebaseAdminDatabase: () => ({
        doc: () => ({ get: async () => ({ data: () => christmasCampaign }) }),
        collection: () => ({
          orderBy: () => ({
            get: async () => ({
              docs: christmasSets.map((row) => ({
                id: row.id,
                data: () => ({ ...row, published: false }),
              })),
            }),
          }),
        }),
      }),
    },
  });
  assert.deepEqual(await api.freshPromoSets(), []);
  assert.equal(reads, 0);
  const { matchesProfile } =
    await import("../../src/content/promo-profiles.ts");
  const [card] = views(christmasSets);
  for (const key of ["missing", "profile", "top"])
    assert.equal(
      matchesProfile({
        ...card!,
        gallery: [...card!.gallery, { key, alt: "Photo" }],
      }),
      false,
    );
});

test("stock cache thresholds follow quantities in the current composition", () => {
  const { promoThresholdCrossed } = serverModule<
    typeof import("../../src/lib/server/catalog/stale.ts")
  >("src/lib/server/catalog/stale.ts", { "next/cache": {} });
  const stock = (n: number) => ({
    quantity: 10,
    reserved: 10 - n,
    batches: [],
  });
  assert.ok(promoThresholdCrossed(stock(5), stock(4), [5]));
  assert.ok(promoThresholdCrossed(stock(4), stock(5), [5]));
  assert.ok(promoThresholdCrossed(stock(10), stock(9), [5]));
  assert.ok(!promoThresholdCrossed(stock(7), stock(6), [5]));
  assert.ok(promoThresholdCrossed(stock(7), stock(6), [5, 7]));
  assert.ok(!promoThresholdCrossed(stock(4), stock(3), []));
  assert.ok(!promoThresholdCrossed(stock(4), stock(4), [4]));
});
