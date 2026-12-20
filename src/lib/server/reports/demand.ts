import "server-only";
import { unstable_cache } from "next/cache";
import { kyivDayStart } from "@/domain/analytics-window";
import { shiftDate } from "@/domain/report-days";
import {
  demandSummary,
  labelDemand,
  type RequestRow,
  type DemandLabels,
} from "@/domain/restock-demand";
import { catalogCollections } from "@/lib/catalog-collections";
import { catalogTag } from "../catalog/stale";
import { promoEnabled, localPromoCatalog } from "../catalog/promo-enabled";
import { readManagedPromoCampaign } from "../catalog/promo-campaign";
import { firebaseAdminDatabase } from "../firestore";
import { readStock, reportKeys, promoRows } from "./catalog";
import type { Result } from "./query";

const readDemandTotals = unstable_cache(
  async (
    today: string,
    recent: boolean,
  ): Promise<Result<ReturnType<typeof demandSummary>>> => {
    const db = firebaseAdminDatabase();
    const notify = db.collection("inquiries").where("kind", "==", "notify");
    const query = recent
      ? notify
          .where("createdAt", ">=", kyivDayStart(shiftDate(today, -30)))
          .where("createdAt", "<", kyivDayStart(today))
      : notify.where("status", "==", "new");
    const snapshot = await query
      .orderBy("createdAt", "desc")
      .limit(501)
      .select(
        "test",
        "createdAt",
        "targetId",
        "variantId",
        "promoVersion",
        ...(recent ? [] : ["customerId"]),
      )
      .get();
    if (snapshot.size > 500) return { error: "limit" };
    const rows = snapshot.docs
      .filter((d) => !d.get("test") && d.get("targetId") !== "checkout-test")
      .map((d) => d.data() as RequestRow);
    if (
      rows.some(
        (r) =>
          typeof r.targetId !== "string" || !Number.isSafeInteger(r.createdAt),
      )
    )
      return { error: "incomplete" };
    const labels: DemandLabels = {
      gifts: new Map(),
      promo: [],
      campaign: null,
    };
    if (rows.some((r) => r.targetId.startsWith("promo-sets/"))) {
      const sets = await promoRows();
      if (!sets) return { error: "limit" };
      labels.promo = sets;
      if (!recent && promoEnabled() && !localPromoCatalog())
        labels.campaign = await readManagedPromoCampaign();
    }
    if (rows.some((r) => r.targetId.startsWith("gifts/"))) {
      const gifts = await db
        .collection(catalogCollections["gift-sets"].records)
        .limit(51)
        .select("data.name.ua")
        .get();
      if (gifts.size > 50) return { error: "limit" };
      labels.gifts = new Map(
        gifts.docs.map((d) => [d.id, d.get("data.name.ua")]),
      );
    }
    return { data: demandSummary(rows, labels, today, recent), at: Date.now() };
  },
  [
    "staff-demand-v1",
    ...reportKeys,
    String(promoEnabled()),
    String(localPromoCatalog()),
  ],
  {
    revalidate: 300,
    tags: [catalogTag("promo-sets"), catalogTag("gift-sets")],
  },
);

export async function readDemand(
  today: string,
  recent: boolean,
): Promise<Result<ReturnType<typeof labelDemand>>> {
  const summary = await readDemandTotals(today, recent);
  if ("error" in summary) return summary;
  const stock = summary.data.items.some((item) => !item.name)
    ? await readStock()
    : { data: [] };
  if ("error" in stock) return stock;
  return {
    data: labelDemand(summary.data, stock.data, recent),
    at: summary.at,
  };
}
