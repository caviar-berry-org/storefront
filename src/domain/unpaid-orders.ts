import type { Order } from "./orders.ts";

// Sent to mono as `validity`.
export const monoInvoiceLifetimeMs = 15 * 60_000;

// After an hour a buyer who retried with another card has had time to reorder.
export const unpaidAlertDelayMs = 60 * 60_000;
export const unpaidAlertWindowMs = 24 * 60 * 60_000;

export function awaitsUnpaidAlert(order: Order, now: number) {
  return (
    order.payment.method === "online" &&
    order.payment.status === "failed" &&
    order.status !== "cancelled" &&
    !order.demo &&
    order.createdAt <= now - unpaidAlertDelayMs &&
    order.createdAt >= now - unpaidAlertWindowMs
  );
}

export type UnpaidAlert = {
  state: "sending" | "sent" | "failed";
  attempts: number;
  at: number;
};

const alertAttempts = 3;
// A run that died mid-send leaves "sending"; a later run may take over.
const staleSendingMs = 15 * 60_000;

export function claimableUnpaidAlert(
  alert: UnpaidAlert | undefined,
  now: number,
) {
  if (!alert) return true;
  if (alert.state === "sent" || alert.attempts >= alertAttempts) return false;
  return alert.state === "failed" || now - alert.at >= staleSendingMs;
}

// https://monobank.ua/api-docs/acquiring/dev/errors/payment
export const technicalFailureCodes = new Set([
  "67",
  "73",
  "74",
  "98",
  "1000",
  "1001",
  "1005",
  "1010",
  "1036",
  "1044",
  "1053",
  "1066",
  "1115",
  "1121",
  "1420",
  "8003",
  "8005",
  "8006",
]);

const declineGroups = {
  funds: ["59"],
  secure: [
    "84",
    "1034",
    "1035",
    "1045",
    "1054",
    "1421",
    "1422",
    "1425",
    "1429",
    "1458",
    "8004",
  ],
  card: ["51", "52", "80", "81", "1014", "1080", "1200"],
  limit: ["50", "58", "60", "61", "62", "63", "83", "1419"],
  unsupported: ["56", "57", "1056", "1064", "1194", "1411", "1436"],
  blocked: [
    "6",
    "40",
    "41",
    "55",
    "68",
    "71",
    "72",
    "75",
    "82",
    "1165",
    "1193",
    "1405",
    "1406",
    "1407",
    "1408",
    "1413",
    "1428",
    "1439",
  ],
  buyerCancelled: ["8002"],
  linkExpired: ["8001"],
} as const;

export type UnpaidReason =
  keyof typeof declineGroups | "abandoned" | "technical" | "declined";

export function unpaidReason(
  providerStatus: string | undefined,
  failureCode: string | undefined,
): UnpaidReason {
  if (providerStatus === "expired") return "abandoned";
  if (!failureCode) return "declined";
  if (technicalFailureCodes.has(failureCode) || failureCode === "54")
    return "technical";
  for (const [reason, codes] of Object.entries(declineGroups))
    if ((codes as readonly string[]).includes(failureCode))
      return reason as UnpaidReason;
  return "declined";
}

// A paid later order outranks a pending one: nobody calls a buyer who has bought.
export function laterOrderOf(order: Order, orders: readonly Order[]) {
  const email = order.customer.email?.toLowerCase();
  const sameBuyer = (other: Order) =>
    order.customer.id
      ? other.customer.id === order.customer.id
      : Boolean(email) && other.customer.email?.toLowerCase() === email;
  const later = orders
    .filter(
      (other) =>
        other.id !== order.id &&
        other.createdAt > order.createdAt &&
        other.status !== "cancelled" &&
        sameBuyer(other),
    )
    .sort((a, b) => a.createdAt - b.createdAt);
  return later.find((other) => other.payment.status === "paid") ?? later[0];
}
