import "server-only";
export function promoEnabled() {
  if (process.env.PROMO_SETS_ENABLED !== "true") return false;
  if (process.env.APP_ENV === "development")
    return process.env.FIREBASE_PROJECT_ID !== "caviar-berry-prod";
  return (
    process.env.APP_ENV === "production" &&
    (!process.env.VERCEL_ENV || process.env.VERCEL_ENV === "production") &&
    process.env.CATALOG_SOURCE === "firestore" &&
    process.env.FIREBASE_PROJECT_ID === "caviar-berry-prod"
  );
}

export function localPromoCatalog() {
  return (
    process.env.APP_ENV === "development" &&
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
