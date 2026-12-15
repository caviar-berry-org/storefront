import "server-only";
export function promoEnabled() {
  return (
    process.env.APP_ENV === "development" &&
    process.env.PROMO_SETS_ENABLED === "true"
  );
}
