import {
  findVariant,
  isVariantAvailable,
  setComponentStock,
  type Product,
  type Variant,
} from "./catalog.ts";
import { promoVersionLimit, type PromoSetView } from "./promo-sets.ts";

export interface CartLine {
  variantId: string;
  quantity: number;
  version?: string;
  priceMinor?: number;
}
export type CartSet = Pick<
  PromoSetView,
  | "id"
  | "kind"
  | "variantId"
  | "name"
  | "version"
  | "priceMinor"
  | "manualOutOfStock"
  | "profileId"
> & {
  cover?: PromoSetView["gallery"][number];
  items: Pick<CartLine, "variantId" | "quantity">[];
};
export type CartCampaign = {
  checkout: boolean;
  deadline: number;
  sets: CartSet[];
  managed: boolean;
  observedAt: number;
};

export function cartSet({
  gallery,
  profileId,
  manualOutOfStock,
  id,
  kind,
  variantId,
  name,
  version,
  priceMinor,
  items,
}: PromoSetView): CartSet {
  return {
    id,
    kind,
    variantId,
    name,
    version,
    priceMinor,
    cover: gallery[0],
    profileId,
    ...(manualOutOfStock && { manualOutOfStock: true }),
    items: items.map(({ variantId, quantity }) => ({ variantId, quantity })),
  };
}
export const MAX_QUANTITY = 99;
export const MAX_CART_SUBTOTAL_MINOR = 10_000_000;
export const CART_KEY = "ucb-cart-v1";
export function quantityLimit(variant: Variant) {
  return isVariantAvailable(variant)
    ? Math.min(MAX_QUANTITY, variant.stockQuantity ?? MAX_QUANTITY)
    : 0;
}
export function cartItem(
  id: string,
  products: readonly Product[],
  sets: readonly CartSet[],
) {
  const set = sets.find((s) => s.variantId === id);
  if (set) return set;
  const match = findVariant(products, id);
  if (!match) return;
  return {
    kind: "caviar" as const,
    id: match.product.id,
    variantId: id,
    name: match.product.name,
    priceMinor: match.variant.priceMinor,
    ...match,
  };
}
export function cartLine(
  item: NonNullable<ReturnType<typeof cartItem>>,
  quantity: number,
): CartLine {
  return {
    variantId: item.variantId,
    quantity,
    ...(item.kind === "promo-sets" && {
      version: item.version,
      priceMinor: item.priceMinor,
    }),
  };
}
export function sameOffer(a: CartLine, b: CartLine) {
  return (
    a.variantId === b.variantId &&
    a.version === b.version &&
    a.priceMinor === b.priceMinor
  );
}
export function validCartItems(items: unknown): items is CartLine[] {
  if (!Array.isArray(items) || items.length > 100) return false;
  const seen = new Set<string>();
  for (const line of items) {
    if (
      !line ||
      typeof line !== "object" ||
      typeof line.variantId !== "string" ||
      !/^[\w-]{1,100}$/.test(line.variantId) ||
      seen.has(line.variantId) ||
      !Number.isSafeInteger(line.quantity) ||
      line.quantity < 1 ||
      line.quantity > MAX_QUANTITY
    )
      return false;
    if (
      Object.keys(line).some(
        (key) =>
          !["variantId", "quantity", "version", "priceMinor"].includes(key),
      )
    )
      return false;
    if (line.version !== undefined || line.priceMinor !== undefined) {
      if (
        !line.variantId.startsWith("promo-") ||
        typeof line.version !== "string" ||
        !line.version ||
        line.version.length > promoVersionLimit ||
        !Number.isSafeInteger(line.priceMinor) ||
        line.priceMinor <= 0
      )
        return false;
    }
    seen.add(line.variantId);
  }
  return true;
}
export function restoreCart(
  value: unknown,
  products: readonly Product[],
  preserveUnknown = false,
): CartLine[] {
  if (!Array.isArray(value)) return [];
  const lines = new Map<string, CartLine>();
  for (const item of value.slice(0, 100)) {
    if (!item || typeof item !== "object") continue;
    const { variantId, quantity, version, priceMinor } = item;
    if (!Number.isSafeInteger(quantity)) continue;
    const set = typeof variantId === "string" && variantId.startsWith("promo-");
    const line = {
      variantId,
      quantity: Math.min(quantity, MAX_QUANTITY),
      ...(set && { version, priceMinor }),
    };
    if (
      !validCartItems([line]) ||
      (!set && !preserveUnknown && !findVariant(products, variantId))
    )
      continue;
    const previous = lines.get(variantId);
    if (previous)
      previous.quantity = Math.min(MAX_QUANTITY, previous.quantity + quantity);
    else lines.set(variantId, line);
  }
  return [...lines.values()];
}
export function packDemand(
  lines: readonly CartLine[],
  sets: readonly CartSet[],
) {
  const demand = new Map<string, number>();
  for (const line of lines) {
    const set = sets.find((s) => s.variantId === line.variantId);
    if (set) {
      for (const { variantId, quantity } of set.items)
        demand.set(
          variantId,
          (demand.get(variantId) ?? 0) + quantity * line.quantity,
        );
    } else
      demand.set(
        line.variantId,
        (demand.get(line.variantId) ?? 0) + line.quantity,
      );
  }
  return demand;
}
function stock(id: string, products: readonly Product[], bundled: boolean) {
  const v = findVariant(products, id)?.variant;
  if (!v) return 0;
  if (bundled) return setComponentStock(v);
  return isVariantAvailable(v) ? (v.stockQuantity ?? MAX_QUANTITY) : 0;
}
export function lineLimit(
  id: string,
  lines: readonly CartLine[],
  products: readonly Product[],
  sets: readonly CartSet[],
) {
  const item = cartItem(id, products, sets);
  if (!item || (item.kind === "promo-sets" && item.manualOutOfStock)) return 0;
  const others = lines.filter((l) => l.variantId !== id);
  const demand = packDemand(others, sets);
  const packs =
    item.kind === "promo-sets" ? item.items : [{ variantId: id, quantity: 1 }];
  let max = MAX_QUANTITY;
  for (const { variantId, quantity } of packs) {
    const free =
      stock(variantId, products, item.kind === "promo-sets") -
      (demand.get(variantId) ?? 0);
    max = Math.min(max, Math.floor(free / quantity));
  }
  return Math.max(0, max);
}
export function changeQuantity(
  lines: readonly CartLine[],
  variantId: string,
  quantity: number,
  products: readonly Product[],
  sets: readonly CartSet[] = [],
): CartLine[] {
  if (quantity === 0) return lines.filter((l) => l.variantId !== variantId);
  if (
    !Number.isSafeInteger(quantity) ||
    quantity < 0 ||
    quantity > MAX_QUANTITY
  )
    return [...lines];
  const previous = lines.find((l) => l.variantId === variantId);
  if (previous && quantity <= previous.quantity)
    return lines.map((l) => (l === previous ? { ...l, quantity } : l));
  const item = cartItem(variantId, products, sets);
  if (!item) return [...lines];
  const next = previous
    ? lines.map((l) => (l === previous ? { ...l, quantity } : l))
    : [...lines, cartLine(item, quantity)];
  return next.length <= 100 && cartSummary(next, products, sets).canCheckout
    ? next
    : [...lines];
}
export function cartSummary(
  lines: readonly CartLine[],
  products: readonly Product[],
  sets: readonly CartSet[] = [],
) {
  let subtotalMinor = 0,
    count = 0;
  const unavailable: string[] = [];
  const demand = packDemand(lines, sets);
  const short = (id: string, bundled: boolean) =>
    (demand.get(id) ?? 0) > stock(id, products, bundled);
  for (const line of lines) {
    const item = cartItem(line.variantId, products, sets);
    count += line.quantity;
    if (
      !item ||
      !sameOffer(line, cartLine(item, line.quantity)) ||
      line.quantity > MAX_QUANTITY ||
      (item.kind === "promo-sets"
        ? item.manualOutOfStock ||
          item.items.some((p) => short(p.variantId, true))
        : short(line.variantId, false))
    )
      unavailable.push(line.variantId);
    if (item) subtotalMinor += item.priceMinor * line.quantity;
  }
  const overLimit = subtotalMinor > MAX_CART_SUBTOTAL_MINOR;
  return {
    subtotalMinor,
    overLimit,
    count,
    unavailable,
    canCheckout: count > 0 && !unavailable.length && !overLimit,
  };
}
