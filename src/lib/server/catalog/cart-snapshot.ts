import "server-only";
import {
  cartItem,
  cartLine,
  sameOffer,
  MAX_QUANTITY,
  packDemand,
  type CartLine,
  type CartSet,
} from "@/domain/cart";
import { findVariant, type Product } from "@/domain/catalog";

export function cartSnapshot(
  lines: readonly CartLine[],
  products: readonly Product[],
  sets: readonly CartSet[],
) {
  const changed = new Set<string>();
  for (const line of lines) {
    const item = cartItem(line.variantId, products, sets);
    if (
      !item ||
      (item.kind === "promo-sets" && item.manualOutOfStock) ||
      !sameOffer(line, cartLine(item, line.quantity))
    )
      changed.add(line.variantId);
  }
  const snapshot = Array.from(packDemand(lines, sets).keys()).flatMap((id) => {
    const v = findVariant(products, id)?.variant;
    return v
      ? [
          {
            id,
            priceMinor: v.priceMinor,
            ...(v.manualOutOfStock && { manualOutOfStock: true }),
            limit: v.available ? (v.stockQuantity ?? MAX_QUANTITY) : 0,
          },
        ]
      : [];
  });
  return { snapshot, changed: [...changed] };
}
