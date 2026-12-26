import assert from "node:assert/strict";
import test from "node:test";
import { resolve } from "node:path";
import {
  christmasCampaign,
  christmasSets,
} from "../../src/content/christmas-sets.ts";
import { orderCollectionPath } from "../../src/domain/orders.ts";
import { promoCapacity } from "../../src/domain/promo-sets.ts";
import {
  catalogCollections,
  catalogSupport,
  promoCampaignPath,
} from "../../src/lib/catalog-collections.ts";
import { initialCaviar } from "../../src/lib/catalog-fixtures.ts";
import { memoryFirestore } from "../helpers/firestore.ts";
import { serverModule } from "../helpers/server-module.ts";

function fixture() {
  const database = memoryFirestore();
  const mocks = {
    [resolve("src/lib/server/firestore.ts")]: {
      firebaseAdminDatabase: () => database.db,
    },
    [resolve("src/lib/server/orders/storage.ts")]: {
      orderCollection: () =>
        database.db.collection(orderCollectionPath("development")),
    },
    "next/cache": { unstable_cache: (method: unknown) => method },
  };
  for (const row of initialCaviar()) {
    database.rows.set(catalogCollections.caviar.records + "/" + row.id, row);
    for (const variant of row.data.copy.ua.variants)
      database.rows.set(catalogSupport.inventory + "/" + variant.id, {
        productId: row.id,
      });
  }
  return {
    ...database,
    mocks,
    editor: serverModule<
      typeof import("../../src/lib/server/catalog/promo-editor.ts")
    >("src/lib/server/catalog/promo-editor.ts", mocks),
  };
}

function offerForm(published: boolean, variant = "trout-200", quantity = "1") {
  const form = new FormData();
  const text = {
    "name.ua": "Тестовий набір",
    "name.en": "Synthetic set",
    price: "4850",
    regularPrice: "5050",
    itemCount: "1",
    "items.0.variantId": variant,
    "items.0.quantity": quantity,
    photoCount: "1",
    "gallery.0.kind": "own",
    "gallery.0.src": "/assets/img/gifts/premium.webp",
    "gallery.0.alt.ua": "Тестове зображення набору",
    "gallery.0.alt.en": "Synthetic set photo",
  };
  for (const [key, value] of Object.entries(text)) form.set(key, value);
  if (published) form.set("published", "on");
  return form;
}

function campaignForm(published: boolean) {
  const form = new FormData();
  for (const [key, value] of Object.entries({
    startsOn: "2026-12-14",
    endsOn: "2027-01-14",
    "title.ua.accent": "Святкові пропозиції",
    "title.en.before": "Seasonal offers",
  }))
    form.set(key, value);
  if (published) form.set("published", "on");
  return form;
}

test("explicit campaign activation and campaign editors use a compare-and-write revision", async () => {
  const { editor, rows } = fixture();
  assert.equal((await editor.readPromoEditorCampaign()).published, false);
  const invalid = campaignForm(true);
  invalid.delete("title.en.before");
  await assert.rejects(
    editor.savePromoCampaign(invalid, 0, "alice"),
    /title.en.before/,
  );
  assert.equal(rows.has(promoCampaignPath), false);
  const result = await Promise.allSettled([
    editor.savePromoCampaign(campaignForm(true), 0, "alice"),
    editor.savePromoCampaign(campaignForm(false), 0, "bob"),
  ]);
  assert.deepEqual(
    result.map(({ status }) => status),
    ["fulfilled", "rejected"],
  );
  assert.equal(rows.get(promoCampaignPath)?.published, true);
  assert.equal(rows.get(promoCampaignPath)?.revision, 1);
  assert.equal(
    [...rows.keys()].filter((key) => key.startsWith(catalogSupport.audit + "/"))
      .length,
    1,
  );
});

test("draft, concurrent visibility changes and restore preserve projection and pack references", async () => {
  const { editor, rows } = fixture();
  const { records, published } = catalogCollections["promo-sets"];
  const id = "synthetic";
  const ref = catalogSupport.packReferences + "/trout-200";
  await editor.savePromoEditorSet(id, false, 0, offerForm(false), "alice");
  assert.equal(rows.has(published + "/" + id), false);
  assert.equal(rows.get(ref)?.count, 1);
  await editor.savePromoEditorSet(id, true, 1, offerForm(true), "alice");
  assert.equal(rows.get(published + "/" + id)?.published, true);
  const rank = rows.get(records + "/" + id)?.rank;
  const result = await Promise.allSettled([
    editor.savePromoEditorSet(id, true, 2, offerForm(false), "alice"),
    editor.savePromoEditorSet(id, true, 2, offerForm(true), "bob"),
  ]);
  assert.deepEqual(
    result.map(({ status }) => status),
    ["fulfilled", "rejected"],
  );
  assert.equal(rows.has(published + "/" + id), false);
  assert.equal(rows.get(ref)?.count, 1);
  assert.equal(rows.get(records + "/" + id)?.archived, true);
  await editor.savePromoEditorSet(
    id,
    true,
    3,
    offerForm(true, "sterlet-50", "2"),
    "alice",
  );
  assert.equal(rows.get(records + "/" + id)?.rank, rank);
  assert.equal(rows.get(ref)?.count, 0);
  assert.equal(
    rows.get(catalogSupport.packReferences + "/sterlet-50")?.count,
    1,
  );
});

test("legacy sets gain a revision and references without duplicating them on later saves", async () => {
  const { rows, editor, mocks, db } = fixture();
  const legacy = christmasSets[0]!;
  rows.set(catalogCollections["promo-sets"].records + "/" + legacy.id, {
    ...legacy,
  });
  rows.set(promoCampaignPath, { ...christmasCampaign });
  const linkChecker = serverModule<
    typeof import("../../src/lib/server/catalog/promo-links.ts")
  >("src/lib/server/catalog/promo-links.ts", mocks);
  const found = await db.runTransaction((tx) =>
    linkChecker.legacyPromoLinks(db as never, tx as never, ["trout-200"]),
  );
  assert.equal(found, true);
  assert.equal((await editor.readPromoEditorSet(legacy.id))?.revision, 0);
  const mismatched = offerForm(true);
  mismatched.set("profileId", legacy.id);
  mismatched.set("gallery.0.kind", "profile");
  await assert.rejects(
    editor.savePromoEditorSet(legacy.id, true, 0, mismatched, "alice"),
    /profileId/,
  );
  await editor.savePromoEditorSet(legacy.id, true, 0, offerForm(true), "alice");
  await editor.savePromoEditorSet(legacy.id, true, 1, offerForm(true), "alice");
  assert.equal(
    rows.get(catalogSupport.packReferences + "/trout-200")?.count,
    1,
  );
});

test("edited pack thresholds cross in both directions without holding ready-made set stock", () => {
  const composition = [
    { variantId: "new-pack", quantity: 5 },
    { variantId: "shared", quantity: 2 },
  ];
  const packs = new Map([
    ["new-pack", 5],
    ["shared", 6],
  ]);
  assert.equal(promoCapacity(composition, packs), 1);
  packs.set("new-pack", 4);
  assert.equal(promoCapacity(composition, packs), 0);
  packs.set("new-pack", 12);
  assert.equal(promoCapacity(composition, packs), 2);
  packs.set("shared", 1);
  assert.equal(promoCapacity(composition, packs), 0);
});

test("a failed save preserves the published revision, references and audit", async () => {
  const { editor, rows, unavailable } = fixture();
  await editor.savePromoEditorSet("test", false, 0, offerForm(true), "alice");
  const previous = structuredClone(rows);
  unavailable();
  await assert.rejects(
    editor.savePromoEditorSet(
      "test",
      true,
      1,
      offerForm(false, "sterlet-50"),
      "alice",
    ),
  );
  assert.deepEqual(rows, previous);
});

test("archiving a legacy offer preserves its rank and deletion protects orders before and after history markers", async () => {
  const { editor, rows } = fixture();
  const offer = christmasSets[0]!;
  const { id, rank, data } = offer;
  const { records, published } = catalogCollections["promo-sets"];
  const record = `${records}/${id}`;
  const projection = `${published}/${id}`;
  const pack = `${catalogSupport.packReferences}/${data.items[0]!.variantId}`;
  const history = `${catalogSupport.historicalReferences}/promo-sets-${id}`;
  const order = `${orderCollectionPath("development")}/legacy-order`;
  rows.set(record, { ...offer });
  rows.set(projection, { ...offer });
  rows.set(pack, { count: 2 });

  await editor.changePromoEditorVisibility(id, 0, "hide", "alice");
  assert.equal(rows.has(projection), false);
  assert.equal(rows.get(record)?.archived, true);
  assert.equal(rows.get(pack)?.count, 3);
  await assert.rejects(
    editor.changePromoEditorVisibility(id, 0, "restore", "bob"),
  );
  await editor.changePromoEditorVisibility(id, 1, "restore", "alice");
  assert.equal(rows.get(projection)?.published, true);
  assert.equal(rows.get(record)?.rank, rank);

  rows.set(order, { lines: [{ kind: "promo-sets", productId: id }] });
  await assert.rejects(
    editor.changePromoEditorVisibility(id, 2, "delete", "alice"),
    /linked: history/,
  );
  rows.delete(order);
  rows.set(history, { orders: true });
  await assert.rejects(
    editor.changePromoEditorVisibility(id, 2, "delete", "alice"),
    /linked: history/,
  );
  assert.equal(rows.get(pack)?.count, 3);
  assert.equal(rows.get(projection)?.published, true);

  rows.delete(history);
  await editor.changePromoEditorVisibility(id, 2, "delete", "alice");
  assert.equal(rows.has(record), false);
  assert.equal(rows.has(projection), false);
  assert.equal(rows.get(pack)?.count, 2);
});

test("publish an archived offer as unavailable in one save and resume it later", async () => {
  const { editor, rows } = fixture();
  const id = "synthetic",
    { published, records } = catalogCollections["promo-sets"];
  await editor.savePromoEditorSet(id, false, 0, offerForm(true), "alice");
  await editor.changePromoEditorVisibility(id, 1, "hide", "alice");
  const form = offerForm(true);
  form.set("manualOutOfStock", "on");
  form.set("expectedRestockOn", "2026-12-28");
  await editor.savePromoEditorSet(id, true, 2, form, "alice");
  for (const path of [published, records]) {
    const record = rows.get(path + "/" + id);
    assert.equal(record?.published, true);
    assert.equal(
      (record?.data as { expectedRestockOn?: string }).expectedRestockOn,
      "2026-12-28",
    );
    assert.equal(
      (record?.data as { manualOutOfStock?: boolean }).manualOutOfStock,
      true,
    );
  }
  await editor.savePromoEditorSet(id, true, 3, offerForm(true), "alice");
  assert.ok(
    !(rows.get(published + "/" + id)?.data as { manualOutOfStock?: boolean })
      .manualOutOfStock,
  );
  assert.equal(
    rows.get(catalogSupport.packReferences + "/trout-200")?.count,
    1,
  );
});

test("saving a composed set validates both languages, projects extras and preserves pack counters", async () => {
  const { editor, rows } = fixture();
  const form = offerForm(true, "hybrid-50");
  const save = (revision: number) =>
    editor.savePromoEditorSet("special", revision > 0, revision, form, "alice");
  form.set("profileId", "auto");
  form.set("gallery.0.kind", "profile");
  form.set("slogan.ua", "Слоган");
  await assert.rejects(save(0), /slogan.en/);
  form.set("slogan.en", "Slogan");
  form.set("extraCount", "2");
  form.set("extras.0.ua", "Ложечка");
  form.set("extras.0.en", "Spoon");
  form.set("extras.1.ua", "Листівка");
  await assert.rejects(save(0), /extras.1.en/);
  form.set("extras.1.en", "Card");
  form.set("featuredExtra", "2");
  await assert.rejects(save(0), /featuredExtra/);
  form.set("featuredExtra", "1");
  await save(0);
  const path = catalogCollections["promo-sets"].published + "/special";
  const data = () =>
    rows.get(path)?.data as (typeof christmasSets)[number]["data"];
  assert.equal(data().featuredExtra, 1);
  assert.equal(data().slogan?.en, "Slogan");
  assert.deepEqual(
    data().extras?.map((e) => e.ua),
    ["Ложечка", "Листівка"],
  );
  form.set("extraCount", "0");
  form.delete("featuredExtra");
  await save(1);
  assert.equal(data().extras, undefined);
  assert.equal(
    rows.get(catalogSupport.packReferences + "/hybrid-50")?.count,
    1,
  );
});
