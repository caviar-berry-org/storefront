import type { Locale } from "@/i18n/routing";

type LegalDocument = "offer";

type LegalParagraph =
  string | { id: string; text: string; items: string[]; conclusion: string };

export interface LegalContent {
  title: string;
  description: string;
  revision: string;
  sections: { id?: string; title: string; paragraphs: LegalParagraph[] }[];
}

const documents = {
  ua: {
    offer: () => import("./ua/offer.json"),
  },
  en: {
    offer: () => import("./en/offer.json"),
  },
} satisfies Record<
  Locale,
  Record<LegalDocument, () => Promise<{ default: LegalContent }>>
>;

export async function getLegalContent(locale: Locale, document: LegalDocument) {
  return (await documents[locale][document]()).default;
}
