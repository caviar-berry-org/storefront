import type { PromoSetRecord } from "../domain/promo-sets.ts";
import { christmasCampaign, christmasSets } from "./christmas-sets.ts";

const spoon = {
  ua: "Перламутрова ложечка у подарунок",
  en: "Complimentary mother-of-pearl spoon",
};
const extras = [
  { ua: "Новорічна листівка", en: "New Year’s card" },
  { ua: "Святкова подарункова упаковка", en: "Festive gift packaging" },
];

function assortment(small: boolean, quantity: number) {
  return ["hybrid", "premium", "trout"].map((product) => ({
    variantId:
      product + "-" + (product === "trout" ? 2 : 1) * (small ? 50 : 100),
    quantity,
  }));
}

const offers = {
  christmas: {
    id: "new-year-antistress",
    name: { ua: "Новорічний антистрес", en: "New Year’s Anti-Stress" },
    slogan: {
      ua: "Рік був непростий, але ми його пережили!",
      en: "It’s been a tough year, but we made it through!",
    },
    items: assortment(true, 1),
    regularPriceMinor: 535000,
    priceMinor: 485000,
  },
  "anti-stress": {
    id: "caviar-powerbank",
    name: { ua: "Ікорний Powerbank", en: "Caviar Powerbank" },
    slogan: {
      ua: "Заряджає незалежно від наявності електроенергії.",
      en: "Recharges you even when the power is out.",
    },
    items: assortment(false, 1),
    regularPriceMinor: 1014000,
    priceMinor: 914000,
  },
  "big-boss": {
    id: "big-boss-new-year",
    name: { ua: "BIG BOSS New Year", en: "BIG BOSS New Year" },
    slogan: {
      ua: "Енергонезалежний вибір.",
      en: "The power-independent choice.",
    },
    items: assortment(false, 2),
    regularPriceMinor: 2028000,
    priceMinor: 1828000,
  },
};

export const newYearSets: PromoSetRecord[] = christmasSets.map((row) => {
  if (row.id === "good-company")
    return { ...row, data: { ...row.data, manualOutOfStock: true } };
  if (!Object.hasOwn(offers, row.id)) return row;
  const offer = offers[row.id as keyof typeof offers];
  const { id, ...details } = offer;
  const { ua, en } = details.name;
  return {
    id,
    rank: row.rank,
    published: true,
    data: {
      ...details,
      campaignId: christmasCampaign.id,
      profileId: "auto",
      extras: (row.id === "big-boss" ? [spoon, ...extras] : extras).map(
        (extra) => ({ ...extra }),
      ),
      ...(row.id === "big-boss" && { featuredExtra: 0 }),
      gallery: [
        {
          key: "profile",
          alt: {
            ua: `Баночки набору «${ua}» у профіль`,
            en: `Side view of the ${en} set`,
          },
        },
        {
          key: "top",
          alt: {
            ua: `Гібрид білуги, Premium і форель у наборі «${ua}» згори`,
            en: `Beluga hybrid, Premium and trout roe in the ${en} set from above`,
          },
        },
        ...row.data.gallery.slice(2),
      ],
    },
  };
});
