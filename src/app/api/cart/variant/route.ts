import { cartPromoSets } from "@/lib/server/catalog/promo-sets";
import { cartSnapshot } from "@/lib/server/catalog/cart-snapshot";
import {
  cachedCaviarProduct,
  storefrontCaviar,
} from "@/lib/server/catalog/storefront";
import {
  quantityLimit,
  cartItem,
  cartLine,
  cartSummary,
  lineLimit,
  validCartItems,
} from "@/domain/cart";
import { validCatalogId } from "@/domain/managed-catalog";

import {
  formError,
  formTranslator,
  readFormRequest,
  sameOrigin,
} from "@/lib/server/form-request";

export async function POST(request: Request) {
  const t = formTranslator(request);
  const input = await readFormRequest(request);
  if ("status" in input)
    return formError(t, input.status, "INVALID_REQUEST", input.message);

  if (!sameOrigin(request))
    return formError(t, 403, "INVALID_REQUEST", "forms.invalidRequest");

  const { productId, variantId } = input.data;
  if (!validCatalogId(productId) || !validCatalogId(variantId))
    return formError(t, 422, "INVALID_CART", "checkout.invalidCart");

  try {
    const { items, target } = input.data;
    if (
      items !== undefined ||
      target !== undefined ||
      variantId.startsWith("promo-")
    ) {
      const targets = [target];
      if (
        !validCartItems(items) ||
        !validCartItems(targets) ||
        targets[0]?.variantId !== variantId ||
        (!items.some((l) => l.variantId === variantId) && items.length >= 100)
      )
        return formError(t, 422, "INVALID_CART", "checkout.invalidCart");
      const products = await storefrontCaviar("ua");
      const sets = await cartPromoSets(products);
      const item = cartItem(variantId, products, sets);
      const headers = { "Cache-Control": "no-store" };
      const { changed, snapshot } = cartSnapshot(
        [...items, targets[0]],
        products,
        sets,
      );
      if (!item || item.id !== productId || changed.length)
        return Response.json({ changed }, { status: 409, headers });
      const limit = lineLimit(variantId, items, products, sets);
      const quantity =
        input.data.fitStock === true
          ? Math.min(limit, targets[0].quantity)
          : targets[0].quantity;
      const next = items.filter((l) => l.variantId !== variantId);
      if (quantity) next.push(cartLine(item, quantity));
      const summary = cartSummary(next, products, sets);
      return Response.json(
        {
          limit,
          priceMinor: item.priceMinor,
          snapshot,
          overLimit: summary.overLimit,
          unavailable: summary.unavailable,
        },
        { headers },
      );
    }
    const product = await cachedCaviarProduct(productId);
    const variant = product?.variants.find(({ id }) => id === variantId);
    return Response.json(
      {
        limit: variant ? quantityLimit(variant) : 0,
        priceMinor: variant?.priceMinor ?? null,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return formError(t, 503, "CART_CHECK_UNAVAILABLE", "cart.checkUnavailable");
  }
}
