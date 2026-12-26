import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import {
  christmasCampaign,
  christmasSets,
} from "../../src/content/christmas-sets.ts";
import { newYearSets } from "../../src/content/new-year-sets.ts";
import {
  matchesProfile,
  promoPositions,
  reviewedProfile,
} from "../../src/content/promo-profiles.ts";
import {
  matchesPromoVersion,
  projectPromoSet,
  promoSetViews,
} from "../../src/domain/promo-sets.ts";
import { initialCaviar } from "../../src/lib/catalog-fixtures.ts";
import { googleMerchantSets } from "../../src/lib/google-merchant-feed.ts";
import { fixture, event } from "../helpers/promo-checkout.ts";

const products = initialCaviar().map(({ data }) => ({
  ...data.copy.ua,
  variants: data.copy.ua.variants.map((v) => ({ ...v, stockQuantity: 10 })),
}));
const views = promoSetViews(newYearSets, christmasCampaign.id, products, "ua");

test("New Year prices, contents, stock thresholds and reviewed Merchant photos agree", async () => {
  assert.deepEqual(
    views.map((s) => [
      s.jars,
      s.weightGrams,
      s.regularPriceMinor,
      s.priceMinor,
      s.savingMinor,
      s.stockQuantity,
    ]),
    [
      [3, 200, 535000, 485000, 50000, 10],
      [3, 400, 1014000, 914000, 100000, 10],
      [6, 800, 2028000, 1828000, 200000, 5],
      [12, 2500, 1573000, 1505000, 68000, 0],
    ],
  );
  const feed = googleMerchantSets("https://caviar.net.ua", {
    campaign: christmasCampaign,
    sets: views,
  });
  assert.equal(feed.match(/<item>/g)?.length, 4);
  assert.deepEqual(
    views.map((s) => s.id),
    [
      "new-year-antistress",
      "caviar-powerbank",
      "big-boss-new-year",
      "good-company",
    ],
  );
  for (const old of christmasSets.slice(0, 3))
    assert.ok(!feed.includes(">" + "promo-" + old.id + "<"));
  for (const view of views) {
    assert.ok(feed.includes(">" + view.variantId + "<"));
    assert.ok(feed.includes("/ua/promo-sets/" + view.id));
  }
  assert.equal(feed.match(/Перламутрова ложечка/g)?.length, 1);
  assert.equal(feed.match(/Новорічна листівка/g)?.length, 3);
  assert.equal(feed.match(/Святкова подарункова упаковка/g)?.length, 3);
  assert.equal(feed.split(christmasCampaign.ready.ua).length - 1, 1);
  assert.equal(views[3]!.hasPackaging, false);
  for (const [i, view] of views.slice(0, 3).entries()) {
    const en = projectPromoSet(newYearSets[i]!, products, "en")!;
    assert.equal(view.version, en.version);
    assert.ok(matchesPromoVersion(newYearSets[i]!, view.version));
    assert.ok(!matchesPromoVersion(christmasSets[i]!, view.version));
    assert.ok(view.slogan && en.slogan && view.slogan !== en.slogan);
    assert.equal(view.extras.length, i === 2 ? 3 : 2);
    assert.equal(
      en.extras.some((e) => e.includes("spoon")),
      i === 2,
    );
    assert.equal(view.featuredExtra, i === 2 ? 0 : undefined);
    assert.ok(matchesProfile(view));
    const ids =
      i === 0
        ? ["hybrid-50", "premium-50", "trout-100"]
        : ["hybrid-100", "premium-100", "trout-200"];
    const expected = (i === 2 ? [...ids, ...ids] : ids).sort();
    for (const [side, positions] of Object.entries(promoPositions(view)!)) {
      assert.deepEqual(positions.map(([id]) => id).sort(), expected);
      const file =
        "/assets/img/merchant-sets/" +
        reviewedProfile(view) +
        "-" +
        side +
        ".webp";
      assert.ok(feed.includes(file));
      const meta = await sharp("public" + file).metadata();
      assert.equal(meta.width, 1440);
      assert.equal(meta.height, 1440);
    }
    assert.ok(feed.includes((view.priceMinor / 100).toFixed(2) + " UAH"));
  }
});

test("packaging follows bilingual extras when a set is copied or edited", () => {
  const row = structuredClone(newYearSets[0]!);
  row.id = "spring-selection";
  const card = { ua: "Вітальна листівка", en: "Greeting card" };
  const spoon = { ua: "Ложечка в упаковці", en: "Individually wrapped spoon" };
  const check = (expected: boolean) => {
    for (const locale of ["ua", "en"] as const) {
      const set = projectPromoSet(row, products, locale)!;
      assert.equal(set.hasPackaging, expected);
      assert.deepEqual(
        set.extras,
        row.data.extras!.map((e) => e[locale]),
      );
      assert.ok(matchesPromoVersion(row, set.version));
    }
  };
  row.data.extras = [card, spoon];
  check(false);
  row.data.extras.unshift({ ua: "Святкове ПАКУВАННЯ", en: "Festive wrap" });
  check(true);
  row.data.extras = [spoon, { ua: "Святковий бокс", en: "Gift box" }];
  check(true);
  row.data.extras.pop();
  check(false);
});

test("automatic photos support repeated jars and never reuse mismatched feed images", () => {
  const row = structuredClone(newYearSets[0]!);
  for (let n = 1; n <= 12; n++) {
    row.data.items = [{ variantId: "premium-50", quantity: n }];
    const view = projectPromoSet(row, products, "ua")!;
    assert.ok(matchesProfile(view));
    assert.equal(reviewedProfile(view), undefined);
    const positions = promoPositions(view)!;
    for (const side of [positions.profile, positions.top]) {
      assert.equal(side.length, n);
      assert.ok(
        side.every(
          ([id, x, y, w]) =>
            id === "premium-50" &&
            x >= w / 2 &&
            x + w / 2 <= 100 &&
            y > 0 &&
            y <= 100,
        ),
      );
    }
    assert.doesNotMatch(
      googleMerchantSets("https://caviar.net.ua", {
        campaign: christmasCampaign,
        sets: [view],
      }),
      /<item>/,
    );
  }
  for (const [variantId, quantity] of [
    ["premium-400", 1],
    ["trout-200", 13],
  ] as const) {
    row.data.items = [{ variantId, quantity }];
    assert.equal(matchesProfile(projectPromoSet(row, products, "ua")!), false);
  }
});

test("mixed layouts preserve packs, frame both views and separate overhead jars", () => {
  const ids = [
    "trout-500",
    "sterlet-100",
    "premium-50",
    "hybrid-50",
    "trout-100",
    "sterlet-50",
    "premium-100",
    "hybrid-100",
    "trout-200",
  ];
  for (let n = 1; n <= 12; n++) {
    const items = ids.slice(0, n).map((variantId, i) => ({
      variantId,
      quantity: i ? 1 : Math.max(1, n - ids.length + 1),
    }));
    const { profile, top } = promoPositions({ profileId: "auto", items })!;
    for (const side of [profile, top]) {
      assert.equal(side.length, n);
      for (const item of items) {
        assert.equal(
          side.filter(([id]) => id === item.variantId).length,
          item.quantity,
        );
      }
      for (const [, x, y, width] of side) {
        assert.ok(x >= width / 2 && x + width / 2 <= 100);
        assert.ok(
          side === top
            ? y >= width / 2 && y + width / 2 <= 100
            : y >= width * 1.2 && y <= 100,
        );
      }
    }
    top.forEach(([, x, y, width], index) => {
      for (const [, a, b, w] of top.slice(0, index))
        assert.ok(Math.hypot(x - a, y - b) >= (width + w) / 2);
    });
  }
});

test("legacy gifts keep their version, slogans and highlighting are independent of packing", () => {
  const row = structuredClone(christmasSets[2]!);
  const old = projectPromoSet(row, products, "ua")!;
  row.data.extras = [row.data.gift!];
  delete row.data.gift;
  row.data.slogan = { ua: "Слоган", en: "Slogan" };
  assert.equal(projectPromoSet(row, products, "en")!.version, old.version);
  assert.ok(matchesProfile(projectPromoSet(row, products, "ua")!));
  row.data.extras.push({ ua: "Пакування", en: "Packaging" });
  assert.ok(!matchesPromoVersion(row, old.version));
  const changed = projectPromoSet(row, products, "en")!;
  row.data.featuredExtra = 1;
  assert.equal(projectPromoSet(row, products, "ua")!.version, changed.version);
  row.data.extras[1]!.ua = "Листівка";
  assert.ok(!matchesPromoVersion(row, changed.version));
});

test("New Year checkout freezes extras per set, reserves jars only and rejects stale contents", async (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: Date.parse("2026-12-26T12:00:00Z"),
  });
  const f = fixture(undefined, newYearSets);
  const input = f.input([
    f.set("new-year-antistress"),
    f.set("caviar-powerbank"),
    f.set("big-boss-new-year"),
    { variantId: "trout-200", quantity: 1 },
  ]);
  input.locale = "en";
  const order = await f.payment.ensureInvoice(await f.create(input));
  assert.equal(order.lines.length, 4);
  assert.equal(order.totalMinor, (4850 + 9140 + 18280 + 1250) * 100);
  assert.equal(order.inventoryLines?.length, 6);
  assert.equal(f.stock("trout-200").reserved, 4);
  assert.equal(f.stock("hybrid-100").reserved, 3);
  assert.equal(f.stock("premium-50").reserved, 1);
  f.rowsBySet[2]!.data.extras![1]!.ua = "Інше";
  await assert.rejects(f.create(input), /STOCK/);
  const paid = await f.payment.applyPayment(event(order), "webhook");
  assert.equal(f.stock("trout-200").quantity, 96);
  for (const line of paid.lines)
    if (line.kind === "promo-sets") {
      assert.deepEqual(line.extras, [
        ...(line.productId === "big-boss-new-year"
          ? ["Перламутрова ложечка у подарунок"]
          : []),
        "Новорічна листівка",
        "Святкова подарункова упаковка",
      ]);
    }
});
