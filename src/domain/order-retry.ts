import { customerSearchTerm } from "./customer-directory.ts";
import type { Order, OrderSummary, OrderRetry } from "./orders.ts";
import { unpaidAlertWindowMs } from "./unpaid-orders.ts";

export type RetryCandidate = OrderSummary & Pick<Order, "lines">;

export function failedOnline(order: OrderSummary) {
  return (
    order.type === "online" &&
    order.payment?.status === "failed" &&
    order.status !== "cancelled" &&
    order.status !== "dispute" &&
    !order.demo
  );
}

function normalized(value: string | null) {
  return value?.trim().toLowerCase().replace(/\s+/g, " ");
}

function basket(order: RetryCandidate) {
  return JSON.stringify(
    order.lines
      .map((line) =>
        JSON.stringify([
          line.productId,
          line.variantId,
          line.quantity,
          line.unitPriceMinor,
          line.kind === "promo-sets" ? line.version : line.weightGrams,
        ]),
      )
      .sort(),
  );
}

export function findRetry(
  order: RetryCandidate,
  others: readonly RetryCandidate[],
): OrderRetry | undefined {
  if (!failedOnline(order) || !order.lines?.length) return;
  const email = normalized(order.customer.email);
  const name = normalized(order.customer.name);
  const phone = customerSearchTerm(order.customer.phone ?? "");
  if (!phone || !name || !email) return;
  const items = basket(order);
  const matches = others
    .filter(
      (other) =>
        other.id !== order.id &&
        other.createdAt > order.createdAt &&
        other.createdAt <= order.createdAt + unpaidAlertWindowMs &&
        !other.demo &&
        other.status !== "cancelled" &&
        other.status !== "dispute" &&
        (other.payment?.status === "paid" ||
          (other.type !== "online" && other.payment?.status === "pending")) &&
        other.totalMinor === order.totalMinor &&
        normalized(other.customer.name) === name &&
        normalized(other.customer.email) === email &&
        customerSearchTerm(other.customer.phone ?? "") === phone &&
        other.lines?.length &&
        basket(other) === items,
    )
    .sort((a, b) => a.createdAt - b.createdAt);
  const next =
    matches.find((row) => row.payment?.status === "paid") ?? matches[0];
  return (
    next && {
      id: next.id,
      number: next.number,
      type: next.type,
      paid: next.payment?.status === "paid",
    }
  );
}
