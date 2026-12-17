import { journal } from "../content/journal.ts";
import { isTestProduct, type Product } from "../domain/catalog.ts";
import type { CartSet } from "../domain/cart.ts";
import { validCatalogId, type GiftView } from "../domain/managed-catalog.ts";
import type { Locale } from "../i18n/routing.ts";
import { giftPath } from "./gift-listing.ts";

export function publicAnalyticsPaths(
  locale: Locale,
  products: readonly Pick<Product, "id" | "slug">[],
  gifts: readonly Pick<GiftView, "key">[],
  sets: readonly Pick<CartSet, "id">[] = [],
) {
  return [
    `/${locale}`,
    `/${locale}/offer`,
    ...products
      .filter((product) => !isTestProduct(product))
      .map((product) => `/${locale}/products/${product.slug}`),
    ...gifts
      .filter(({ key }) => validCatalogId(key))
      .map(({ key }) => `/${locale}${giftPath(key)}`),
    ...sets
      .filter(({ id }) => validCatalogId(id))
      .map(({ id }) => `/${locale}/promo-sets/${id}`),
    ...journal.map((article) => `/${locale}/journal/${article.slug}`),
  ];
}
