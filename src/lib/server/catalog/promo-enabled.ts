import "server-only";
export function promoEnabled() {
  return (
    process.env.APP_ENV === "development" &&
    process.env.PROMO_SETS_ENABLED === "true"
  );
}

export function localPromoCatalog() {
  return (
    process.env.NODE_ENV === "development" &&
    !process.env.VERCEL &&
    process.env.PROMO_SETS_LOCAL_CATALOG === "true"
  );
}

export function promoCheckoutEnabled() {
  return (
    promoEnabled() &&
    !localPromoCatalog() &&
    process.env.CATALOG_SOURCE === "firestore" &&
    process.env.CHECKOUT_ENABLED === "true"
  );
}
