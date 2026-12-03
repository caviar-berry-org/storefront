import {
  isVariantAvailable,
  type Product,
  type Variant,
} from "../domain/catalog.ts";
import { bundledCatalogSource } from "./bundled-catalog-source.ts";
import { getTranslator } from "../i18n/index.ts";
import { localizedPath, type Locale } from "../i18n/routing.ts";

export const caviarBrand = "Ukrainian Caviar Berry";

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
