import type { GiftView } from "../domain/managed-catalog.ts";
import { getTranslator } from "../i18n/index.ts";
import type { Locale } from "../i18n/routing.ts";
import { bundledCatalogSource } from "./bundled-catalog-source.ts";

export function giftPath(id: string) {
  return `/gifts/${id}`;
}

export function giftListing(gift: GiftView, locale: Locale) {
  const t = getTranslator(locale);
  const title = t("gifts.detailTitle", { name: gift.name });
  const contents = gift.items.map((item) => item.trim()).filter(Boolean);
  const list = new Intl.ListFormat(locale === "ua" ? "uk" : "en-GB");
  const description = contents.length
    ? `${title}. ${t("gifts.detailSummary", { contents: list.format(contents).replace(/\.$/, "") })}`
    : `${title}. ${t("gifts.detailInquiry")}`;
  return {
    path: giftPath(gift.key),
    title,
    description,
    image: gift.image
      ? bundledCatalogSource(gift.image).split("#")[0]
      : undefined,
  };
}
