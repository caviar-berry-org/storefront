import assert from "node:assert/strict";
import test from "node:test";
import { rotateNewYearSets } from "../../scripts/rotate-new-year-sets.ts";
import { christmasSets } from "../../src/content/christmas-sets.ts";
import { newYearSets } from "../../src/content/new-year-sets.ts";
import { closedCalendarWindow } from "../../src/domain/payment-report.ts";
import {
  catalogCollections,
  catalogSupport,
} from "../../src/lib/catalog-collections.ts";
import { event, fixture } from "../helpers/promo-checkout.ts";
import { serverModule } from "../helpers/server-module.ts";

test(
  "rotating offers preserves old orders, late payments and separate reports for one campaign",
  { skip: !process.env.FIRESTORE_EMULATOR_HOST },
  async (t) => {
    const host = process.env.FIRESTORE_EMULATOR_HOST!;
    assert.match(host, /^127\.0\.0\.1:\d+$/);
    const { Firestore } = await import("@google-cloud/firestore");
    const db = new Firestore({
      host,
      ssl: false,
      projectId: "demo-rotation-" + crypto.randomUUID().slice(0, 8),
    });
    t.after(() => db.terminate());
    const old = fixture(db);
    const paths = catalogCollections["promo-sets"];
    await Promise.all([...old.rows].map(([key, row]) => db.doc(key).set(row)));
    for (const row of christmasSets)
      await db.collection(paths.records).doc(row.id).set(row);
    const products = await db
      .collection(catalogCollections.caviar.records)
      .get();
    for (const p of products.docs)
      for (const id of Object.keys(p.get("data.stock")))
        await db
          .collection(catalogSupport.inventory)
          .doc(id)
          .set({ productId: p.id });
    const basket = old.input([old.set("christmas"), old.set("anti-stress")]);
    const invoice = await old.payment.ensureInvoice(await old.create(basket));
    const preview = await rotateNewYearSets(db, "test");
    assert.equal(preview.length, 3);
    assert.ok(
      (await db.collection(paths.published).doc("christmas").get()).exists,
    );
    assert.deepEqual(await rotateNewYearSets(db, "test", true), preview);
    await assert.rejects(rotateNewYearSets(db, "test", true), /already used/);
    const active = await db.collection(paths.published).orderBy("rank").get();
    assert.deepEqual(
      active.docs.map((d) => d.id),
      newYearSets.map((r) => r.id),
    );
    assert.equal(active.docs.at(-1)?.get("data.manualOutOfStock"), true);
    for (const r of christmasSets.slice(0, 3)) {
      const saved = await db.collection(paths.records).doc(r.id).get();
      assert.equal(saved.get("archived"), true);
      assert.deepEqual(saved.get("data"), r.data);
    }
    assert.equal(
      (
        await db
          .collection(catalogSupport.packReferences)
          .doc("hybrid-100")
          .get()
      ).get("count"),
      4,
    );
    await assert.rejects(old.create(basket), /STOCK/);
    const paid = await old.payment.applyPayment(event(invoice), "webhook");
    assert.deepEqual(paid.lines, invoice.lines);
    const fresh = fixture(db, newYearSets);
    const purchase = await fresh.payment.ensureInvoice(
      await fresh.create(
        fresh.input([
          fresh.set("new-year-antistress"),
          fresh.set("caviar-powerbank"),
          fresh.set("big-boss-new-year"),
        ]),
      ),
    );
    const latest = await fresh.payment.applyPayment(event(purchase), "webhook");
    const { readCampaign } = serverModule<
      typeof import("../../src/lib/server/reports/campaign.ts")
    >("src/lib/server/reports/campaign.ts", old.mocks);
    const { readPaymentReport } = serverModule<
      typeof import("../../src/lib/server/payment-report.ts")
    >("src/lib/server/payment-report.ts", old.mocks);
    const reportWindow = closedCalendarWindow(30, Date.now() + 2 * 86400000);
    const result = await readCampaign(reportWindow.days.at(-1)!.firstDay);
    assert.ok("data" in result);
    const { full, recent } = result.data;
    assert.equal(full.count, 2);
    assert.equal(full.amount, paid.totalMinor + latest.totalMinor);
    assert.equal(full.rows.length, 7);
    assert.deepEqual(
      full.rows.filter((r) => r.paused).map((r) => r.id),
      ["good-company"],
    );
    assert.equal(full.rows.filter((r) => r.archived).length, 3);
    assert.equal(full.rows.find((r) => r.id === "big-boss")?.units, 0);
    const report = await readPaymentReport(reportWindow);
    assert.ok(!report.error);
    assert.equal(report.periods[30].totalMinor, full.amount);
    assert.equal(report.sales.goods?.length, 5);
    assert.equal(report.moves?.find((m) => m.sku === "sterlet-50")?.sets, 2);
    for (const line of [...paid.lines, ...latest.lines]) {
      for (const period of [full, recent]) {
        const row = period?.rows.find((r) => r.id === line.productId);
        assert.equal(row?.amount, line.unitPriceMinor);
        assert.ok(row && line.name.includes(row.name));
      }
      const sku: { name: string; now: number } | undefined =
        report.sales.goods?.find((r) => r.sku === line.variantId);
      assert.equal(sku?.name, line.name);
      assert.equal(sku?.now, line.unitPriceMinor);
      for (const period of [report.periods[7], report.periods[30]]) {
        assert.deepEqual(
          period.packs.find((r) => r.sku === line.variantId),
          { sku: line.variantId, name: line.name, units: 1 },
        );
      }
    }
  },
);
