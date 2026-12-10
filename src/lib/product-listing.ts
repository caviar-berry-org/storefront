import {
  isVariantAvailable,
  type Product,
  type Variant,
} from "../domain/catalog.ts";
import { bundledCatalogSource } from "./bundled-catalog-source.ts";
import { getTranslator } from "../i18n/index.ts";
import { formatMoney } from "./format-money.ts";
import { localizedPath, type Locale } from "../i18n/routing.ts";

export const caviarBrand = "Ukrainian Caviar Berry";

/** The price comes from the catalogue, so a snippet cannot disagree with the Offer. */
export function searchDescription(product: Product, locale: Locale) {
  const manual = product.seo?.description?.trim();
  if (manual) return manual;
  const base = product.description.trim();
  const cheapest = product.variants
    .filter(isVariantAvailable)
    .reduce<Variant | undefined>(
      (best, variant) =>
        !best || variant.priceMinor < best.priceMinor ? variant : best,
      undefined,
    );
  if (!cheapest) return base;
  const t = getTranslator(locale);
  return `${base} ${t("product.snippetPrice", {
    value1: formatMoney(cheapest.priceMinor, locale),
    value2: `${cheapest.weightGrams}${t("catalog.text5")}`,
  })}`;
}

export function productVariantListing(
  origin: string,
  locale: Locale,
  product: Product,
  variant: Variant,
) {
  const url = new URL(
    localizedPath(locale, `/products/${product.slug}`),
    origin,
  );
  url.searchParams.set("variant", variant.id);
  const image = new URL(bundledCatalogSource(variant.image), origin);
  image.hash = "";
  const size = `${variant.weightGrams}${getTranslator(locale)("catalog.text5")}`;
  return {
    url: url.href,
    image: image.href,
    name: `${product.name}, ${size}`,
    size,
    price: (variant.priceMinor / 100).toFixed(2),
    inStock: isVariantAvailable(variant),
  };
}
