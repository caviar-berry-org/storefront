import type { CartLine, CartSet } from "./cart.ts";
import type { Order } from "./orders.ts";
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

export const purchasePath = (orderId: string) =>
  `/api/orders/${orderId}/purchase`;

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
  sets: readonly CartSet[] = [],
  priceMinor?: number,
) {
  return lines.flatMap(({ variantId, quantity }) => {
    const set = sets.find((s) => s.variantId === variantId);
    if (set)
      return [
        {
          item_id: variantId,
          item_name: set.name,
          item_variant: "set",
          price: set.priceMinor / 100,
          quantity,
        },
      ];
    const match = findVariant(products, variantId);
    return match
      ? catalogEcommerceItem(match.product, match.variant, quantity, priceMinor)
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

export function purchaseEcommerce(order: Order) {
  if (
    !order.lines.length ||
    !order.number ||
    order.lines.some((line) => isTestProduct({ id: line.productId }))
  )
    return null;
  const shippingMinor = order.shippingMinor ?? 0;
  const netMinor = order.subtotalMinor - order.discountMinor;
  if (
    !Number.isSafeInteger(netMinor) ||
    netMinor < 0 ||
    !Number.isSafeInteger(shippingMinor) ||
    shippingMinor < 0 ||
    order.totalMinor !== netMinor + shippingMinor
  )
    return null;

  const items: EcommerceItem[] = [];
  for (const line of order.lines) {
    const discount = line.discountMinor ?? 0;
    const gross = line.unitPriceMinor * line.quantity;
    if (
      !Number.isSafeInteger(line.quantity) ||
      line.quantity < 1 ||
      !Number.isSafeInteger(line.unitPriceMinor) ||
      line.unitPriceMinor < 0 ||
      !Number.isSafeInteger(gross) ||
      !Number.isSafeInteger(discount) ||
      discount < 0 ||
      discount > gross
    )
      return null;
    const unit = Math.floor((gross - discount) / line.quantity);
    const remainder = (gross - discount) % line.quantity;
    const item = {
      item_id: line.variantId,
      item_name: line.name,
      item_variant:
        line.kind === "promo-sets" ? "set" : `${line.weightGrams} g`,
    };
    items.push({
      ...item,
      price: unit / 100,
      quantity: line.quantity - remainder,
    });
    if (remainder)
      items.push({ ...item, price: (unit + 1) / 100, quantity: remainder });
  }
  if (ecommerceValue(items) !== netMinor / 100) return null;
  return {
    transaction_id: order.number,
    currency: "UAH",
    value: netMinor / 100,
    ...(shippingMinor > 0 && { shipping: shippingMinor / 100 }),
    items,
  };
}

export function purchaseIdentifiers(client: unknown, session: unknown) {
  if (typeof client !== "string" || !/^\d{1,20}\.\d{1,20}$/.test(client))
    return null;
  const sessionId =
    typeof session === "string" && /^\d{1,11}$/.test(session)
      ? Number(session)
      : session;
  return {
    clientId: client,
    ...(typeof sessionId === "number" &&
      Number.isSafeInteger(sessionId) &&
      sessionId > 0 &&
      sessionId <= 99_999_999_999 && { sessionId }),
  };
}
