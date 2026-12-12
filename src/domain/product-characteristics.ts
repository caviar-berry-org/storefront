import { getTranslator } from "../i18n/index.ts";
import type { Locale } from "../i18n/routing.ts";
import type { Product } from "./catalog.ts";

export function productCharacteristics(product: Product, locale: Locale) {
  const t = getTranslator(locale);
  return [
    {
      name: product.fishLabel || t("productDetails.text4"),
      value: product.fish,
    },
    { name: t("productDetails.text5"), value: product.grain },
    { name: t("productDetails.text6"), value: product.ingredients },
    { name: t("productDetails.text7"), value: product.allergen },
    { name: t("productDetails.text8"), value: product.storage },
  ].flatMap(({ name, value }) => {
    const text = value?.trim();
    return text ? [{ name, value: text }] : [];
  });
}
