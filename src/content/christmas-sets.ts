import type { PromoCampaign } from "../domain/promo-campaign.ts";
import type { PromoSetRecord } from "../domain/promo-sets.ts";

export const christmasCampaign = {
  revision: 0,
  description: { ua: "", en: "" },
  ready: {
    ua: "Святково запаковано й готово до вручення",
    en: "Festively wrapped and ready to give",
  },
  back: { ua: "До різдвяних наборів", en: "Back to Christmas sets" },
  related: { ua: "Інші різдвяні набори", en: "Other Christmas sets" },
  id: "christmas-2026",
  startsOn: "2026-12-14",
  endsOn: "2027-01-14",
  title: {
    ua: { before: "Різдвяні", accent: "подарунки", after: "" },
    en: { before: "Christmas", accent: "gifts", after: "" },
  },
  published: true,
  winterDecor: true,
  packaging: {
    ua: "Усі набори у святковій подарунковій упаковці",
    en: "All sets come in festive gift packaging",
  },
} satisfies PromoCampaign;

function pack(variantId: string, quantity = 1) {
  return { variantId, quantity };
}

function photo(key: string, ua: string, en: string) {
  return { key, alt: { ua, en } };
}

export const christmasSets: PromoSetRecord[] = [
  {
    id: "christmas",
    rank: 1,
    data: {
      name: { ua: "Різдвяний", en: "Christmas" },
      priceMinor: 485000,
      regularPriceMinor: 505000,
      items: [pack("sterlet-50"), pack("hybrid-50"), pack("trout-200")],
      gallery: [
        photo(
          "profile",
          "Три банки набору «Різдвяний» збоку",
          "Side view of the three jars in the Christmas set",
        ),
        photo(
          "top",
          "Стерлядь, гібрид білуги й форель згори",
          "Sterlet, beluga hybrid and trout roe from above",
        ),
        photo(
          "serving-19",
          "Баночки ікри серед ялинкових гілок",
          "Caviar jars nestled among fir branches",
        ),
        photo(
          "serving-11",
          "Закуски з чорною ікрою на огірку",
          "Cucumber bites topped with black caviar",
        ),
      ],
    },
  },
  {
    id: "anti-stress",
    rank: 2,
    data: {
      name: { ua: "Антистрес", en: "Anti-Stress" },
      priceMinor: 785000,
      regularPriceMinor: 820000,
      items: [pack("sterlet-50"), pack("hybrid-100"), pack("trout-200", 2)],
      gallery: [
        photo(
          "profile",
          "Чотири банки набору «Антистрес» збоку",
          "Side view of the four jars in the Anti-Stress set",
        ),
        photo(
          "top",
          "Відкриті й закриті банки набору «Антистрес» згори",
          "Open and closed jars in the Anti-Stress set from above",
        ),
        photo(
          "serving-8",
          "Дві банки форелевої ікри та святкова подача",
          "Two jars of trout roe and a festive serving",
        ),
        photo(
          "serving-13",
          "Чорну ікру викладають ложкою на закуску",
          "Spooning black caviar onto a canapé",
        ),
      ],
    },
  },
  {
    id: "big-boss",
    rank: 3,
    data: {
      name: { ua: "BIG BOSS", en: "BIG BOSS" },
      priceMinor: 1555000,
      regularPriceMinor: 1633000,
      items: [
        pack("hybrid-100"),
        pack("premium-100"),
        pack("sterlet-50"),
        pack("trout-500", 2),
      ],
      gift: {
        ua: "Перламутрова ложечка у подарунок",
        en: "Complimentary mother-of-pearl spoon",
      },
      gallery: [
        photo(
          "profile",
          "П’ять банок BIG BOSS зі стерляддю в центрі",
          "Five BIG BOSS jars with sterlet caviar in the centre",
        ),
        photo(
          "top",
          "Відкриті й закриті банки BIG BOSS згори",
          "Open and closed BIG BOSS jars from above",
        ),
        photo(
          "serving-18",
          "Ікра, келихи й бенгальський вогник",
          "Caviar, champagne flutes and a sparkler",
        ),
        photo(
          "serving-2",
          "Чорна ікра на перепелиних яйцях",
          "Quail eggs topped with black caviar",
        ),
      ],
    },
  },
  {
    id: "good-company",
    rank: 4,
    data: {
      name: { ua: "Для міцної компанії", en: "For Good Company" },
      priceMinor: 1505000,
      regularPriceMinor: 1573000,
      items: [pack("trout-500", 2), pack("trout-200", 5), pack("trout-100", 5)],
      gallery: [
        photo(
          "profile",
          "Дванадцять банок форелевої ікри у трьох фасуваннях",
          "Twelve jars of trout roe in three sizes",
        ),
        photo(
          "top",
          "Дванадцять відкритих і закритих банок форелевої ікри згори",
          "Twelve open and closed trout roe jars from above",
        ),
        photo(
          "serving-9",
          "Форелева ікра на ложці зі святковими прикрасами",
          "A spoonful of trout roe with festive decorations",
        ),
        photo(
          "serving-0",
          "Три фасування форелевої ікри",
          "Three sizes of trout roe jars",
        ),
      ],
    },
  },
].map((row) => ({
  ...row,
  published: true,
  data: { ...row.data, campaignId: christmasCampaign.id },
}));
