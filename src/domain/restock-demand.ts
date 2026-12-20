import { kyivDay, kyivDayStart } from "./analytics-window.ts";
import { shiftDate, dayDistance } from "./report-days.ts";
import { type PackStock } from "./stock-speed.ts";
import {
  matchesPromoVersion,
  publishedFor,
  type PromoSetRecord,
} from "./promo-sets.ts";
import type { PromoCampaign } from "./promo-campaign.ts";

export type RequestRow = {
  createdAt: number;
  targetId: string;
  variantId?: string;
  promoVersion?: string;
  customerId?: string;
};
export type DemandLabels = {
  promo: PromoSetRecord[];
  gifts: Map<string, string>;
  campaign: PromoCampaign | null;
};
export function demandSummary(
  rows: RequestRow[],
  labels: DemandLabels,
  today: string,
  recent: boolean,
) {
  const profiles = new Set<string>();
  const groups = new Map<
    string,
    {
      name: string;
      target: string;
      variantId?: string;
      people: Set<string>;
      oldest: number;
      unknown: number;
      now: number;
      before: number;
      month: number;
    }
  >();
  const week = kyivDayStart(shiftDate(today, -7)),
    previous = kyivDayStart(shiftDate(today, -14));
  const { campaign, promo, gifts } = labels;
  let unknown = 0,
    excluded = 0;
  for (const r of rows) {
    const target = r.targetId;
    let name: string;
    const isPromo = target.startsWith("promo-sets/");
    if (isPromo) {
      const set = promo.find((s) => "promo-sets/" + s.id === target);
      if (
        !recent &&
        (!campaign?.published ||
          today < campaign.startsOn ||
          today > campaign.endsOn ||
          kyivDay(r.createdAt) < campaign.startsOn ||
          !set ||
          !publishedFor(set, campaign.id) ||
          !r.promoVersion ||
          !matchesPromoVersion(set, r.promoVersion))
      ) {
        excluded++;
        continue;
      }
      name = "Акційний набір · " + (set?.data.name.ua ?? "Назва недоступна");
    } else if (target.startsWith("gifts/"))
      name =
        "Подарунок · " + (gifts.get(target.slice(6)) ?? "Назва недоступна");
    else name = "";
    const key = JSON.stringify([
      target,
      r.variantId,
      isPromo ? r.promoVersion : null,
    ]);
    const g = groups.get(key) ?? {
      name,
      target,
      variantId: r.variantId,
      people: new Set<string>(),
      oldest: r.createdAt,
      unknown: 0,
      now: 0,
      before: 0,
      month: 0,
    };
    if (r.customerId) {
      profiles.add(r.customerId);
      g.people.add(r.customerId);
    } else {
      unknown++;
      g.unknown++;
    }
    g.oldest = Math.min(g.oldest, r.createdAt);
    if (r.createdAt >= week) g.now++;
    else if (r.createdAt >= previous) g.before++;
    g.month++;
    groups.set(key, g);
  }
  const items = [...groups.values()].map(({ people, oldest, ...g }, index) => ({
    ...g,
    index,
    profiles: people.size,
    age: dayDistance(kyivDay(oldest), today),
  }));
  return { today, profiles: profiles.size, unknown, excluded, items };
}
export function labelDemand(
  summary: ReturnType<typeof demandSummary>,
  packs: PackStock[],
  recent: boolean,
) {
  const items = summary.items.map(({ target, variantId, name, ...row }) => {
    if (!name) {
      const pack = packs.find(
        (p) => p.product === target && p.id === variantId,
      );
      name =
        (pack?.name ??
          packs.find((p) => p.product === target)?.name ??
          "Товар недоступний") +
        " · " +
        (pack ? pack.weight + " г" : "вага невідома");
      if (
        !recent &&
        pack?.paused &&
        pack.stock.quantity !== null &&
        pack.stock.quantity > pack.stock.reserved
      )
        name += " · є запас, продаж на паузі";
    }
    return { ...row, name };
  });
  return { ...summary, items };
}
