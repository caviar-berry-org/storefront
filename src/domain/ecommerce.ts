import type { CartLine } from "./cart.ts";
import {
  findVariant,
  isTestProduct,
  type Product,
  type Variant,
} from "./catalog.ts";

export type EcommerceItem = {
  item_id: string;
  item_name: string;
  item_variant: string;
  price: number;
  quantity: number;
};

export type EcommerceEvent =
  | "view_item"
  | "add_to_cart"
  | "remove_from_cart"
  | "view_cart"
  | "begin_checkout";

export function catalogEcommerceItem(
  product: Product,
  variant: Variant,
  quantity = 1,
  priceMinor = variant.priceMinor,
): EcommerceItem[] {
  return isTestProduct(product) || quantity <= 0
    ? []
    : [
        {
          item_id: variant.id,
          item_name: product.name,
          item_variant: `${variant.weightGrams} g`,
          price: priceMinor / 100,
          quantity,
        },
      ];
}

export function cartEcommerceItems(
  lines: readonly CartLine[],
  products: readonly Product[],
) {
  return lines.flatMap(({ variantId, quantity }) => {
    const match = findVariant(products, variantId);
    return match
      ? catalogEcommerceItem(match.product, match.variant, quantity)
      : [];
  });
}

export function ecommerceValue(items: readonly EcommerceItem[]) {
  return (
    items.reduce(
      (minor, item) => minor + Math.round(item.price * 100) * item.quantity,
      0,
    ) / 100
  );
}
