import "server-only";
import { unstable_cache } from "next/cache";
import { shiftDate } from "@/domain/report-days";
import { campaignResults } from "@/domain/campaign-results";
import { kyivDayStart } from "@/domain/analytics-window";
import { publishedFor } from "@/domain/promo-sets";
import { catalogTag } from "../catalog/stale";
import { readManagedPromoCampaign } from "../catalog/promo-campaign";
import { orderCollection } from "../orders/storage";
import { promoRows, reportKeys } from "./catalog";
import type { Result } from "./query";

export const readCampaign = unstable_cache(
  async (
    today: string,
  ): Promise<Result<NonNullable<ReturnType<typeof campaignResults>>>> => {
    const c = await readManagedPromoCampaign();
    if (!c) return { error: "campaign" };
    const end = today < c.endsOn ? today : c.endsOn;
    const sets = await promoRows();
    if (!sets) return { error: "limit" };
    const current = sets
      .filter((row) => publishedFor(row, c.id))
      .map((r) => ({ id: r.id, name: r.data.name.ua }));
    const snapshot =
      end < c.startsOn
        ? null
        : await orderCollection()
            .where("createdAt", ">=", kyivDayStart(c.startsOn))
            .where("createdAt", "<", kyivDayStart(shiftDate(end, 1)))
            .limit(501)
            .select(
              "createdAt",
              "payment.status",
              "payment.paidAt",
              "totalMinor",
              "demo",
              "lines",
            )
            .get();
    if (snapshot && snapshot.size > 500) return { error: "limit" };
    const data = campaignResults(
      c,
      today,
      current,
      snapshot?.docs.map((d) => ({
        createdAt: d.get("createdAt"),
        paidAt: d.get("payment.paidAt"),
        status: d.get("payment.status"),
        totalMinor: d.get("totalMinor"),
        demo: d.get("demo"),
        lines: d.get("lines"),
      })) ?? [],
    );
    return data ? { data, at: Date.now() } : { error: "incomplete" };
  },
  ["staff-campaign-v1", ...reportKeys],
  { revalidate: 3600, tags: [catalogTag("promo-sets")] },
);
