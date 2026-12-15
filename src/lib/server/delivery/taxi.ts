import "server-only";
export function taxiDeliveryEnabled() {
  return process.env.TAXI_DELIVERY_ENABLED === "true";
}
