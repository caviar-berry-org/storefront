import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import type { Order } from "@/domain/orders";

export function canAccessOrder(
  order: Order | null,
  key: string,
): order is Order {
  if (
    !order?.accessHash ||
    !/^[a-f\d]{64}$/.test(order.accessHash) ||
    key.length > 100
  )
    return false;
  return timingSafeEqual(
    Buffer.from(order.accessHash, "hex"),
    createHash("sha256").update(key).digest(),
  );
}
