import "server-only";
import type { Order, OrderEvent } from "@/domain/orders";
import {
  awaitsUnpaidAlert,
  claimableUnpaidAlert,
  laterOrderOf,
  unpaidAlertWindowMs,
  type UnpaidAlert,
} from "@/domain/unpaid-orders";
import { ordersCopy } from "@/i18n/orders-staff-uk";
import { paymentFailureText } from "@/lib/payment-failure";
import { firebaseAdminDatabase } from "../firestore";
import { ownerOrderFields } from "../mail/templates";
import { notify, telegramEnabled } from "../notify/telegram";
import { ownerTicket } from "../notify/ticket";
import { orderCollection, orderData } from "../orders/storage";
import { reconcileOrder } from "./payment";

const copy = ordersCopy.unpaidAlert;

// "unknown" included: a status read never creates a second debit.
export async function reconcilePendingInvoices({
  olderThanMs = 0,
  now = Date.now(),
  alert = true,
} = {}) {
  const pending = await orderCollection()
    .where("payment.method", "==", "online")
    .where("payment.status", "==", "pending")
    .where("payment.invoiceState", "in", ["ready", "unknown"])
    .limit(10)
    .get();
  let checked = 0,
    unavailable = 0;
  const paid: string[] = [];
  for (const doc of pending.docs) {
    const order = orderData(doc)!;
    if (!order.payment.invoiceId || order.createdAt > now - olderThanMs)
      continue;
    try {
      const settled = await reconcileOrder(order, "scheduled", { alert });
      checked++;
      if (settled?.payment.status === "paid") paid.push(settled.id);
    } catch {
      unavailable++;
    }
  }
  return { checked, unavailable, paid };
}

// A single-field range: no composite index needed.
export async function announceUnpaidOrders(now = Date.now()) {
  if (!telegramEnabled()) return 0;
  const recent = await orderCollection()
    .where("createdAt", ">=", now - unpaidAlertWindowMs)
    .limit(300)
    .get();
  const orders = recent.docs
    .map((doc) => orderData(doc))
    .filter((order): order is Order => Boolean(order));
  let announced = 0;
  for (const order of orders.filter((row) => awaitsUnpaidAlert(row, now)))
    if (await announceUnpaid(order, orders, now)) announced++;
  return announced;
}

async function announceUnpaid(
  order: Order,
  recent: readonly Order[],
  now: number,
) {
  const db = firebaseAdminDatabase();
  const ref = orderCollection(db).doc(order.id);
  const alertRef = ref.collection("alerts").doc("unpaid");
  // Claimed first, so overlapping runs post once.
  const claim = await db.runTransaction(async (tx) => {
    const current = orderData(await tx.get(ref));
    const alert = (await tx.get(alertRef)).data() as UnpaidAlert | undefined;
    if (
      !current ||
      !awaitsUnpaidAlert(current, now) ||
      !claimableUnpaidAlert(alert, now)
    )
      return null;
    const attempts = (alert?.attempts ?? 0) + 1;
    tx.set(alertRef, {
      state: "sending",
      attempts,
      at: now,
    } satisfies UnpaidAlert);
    return { order: current, attempts };
  });
  if (!claim) return false;
  const delivered = await notify(
    "unpaid",
    claim.order.number,
    await unpaidTicket(claim.order, recent),
    { throttleKey: `${order.id}-unpaid`, disclose: true, lead: copy.lead },
  );
  await alertRef
    .set({
      state: delivered ? "sent" : "failed",
      attempts: claim.attempts,
      at: now,
    } satisfies UnpaidAlert)
    .catch(() => {});
  return delivered;
}

async function unpaidTicket(order: Order, recent: readonly Order[]) {
  const code = await failureCode(order);
  const reason =
    paymentFailureText(order.payment.providerStatus, code) +
    (code ? ` (${copy.code} ${code})` : "");
  const later = laterOrderOf(order, recent);
  const laterFields = later && ownerOrderFields(later);
  // Restated above in capitals.
  const fields = ownerOrderFields(order);
  delete fields.payment;
  delete fields.paymentStatus;
  return {
    [copy.method]: copy.methodValue,
    [copy.reason]: reason,
    // Above the ticket: Telegram cuts long messages from the end.
    [copy.admin]: new URL(
      `/admin/orders/${order.id}`,
      process.env.SITE_URL ?? "https://caviar.net.ua",
    ).href,
    ...(later &&
      laterFields && {
        [copy.laterOrder]: `${later.number} · ${laterFields.payment}, ${laterFields.paymentStatus?.toLowerCase()}`,
      }),
    ...ownerTicket(fields),
  };
}

async function failureCode(order: Order) {
  const { invoiceId, modifiedAt, providerStatus } = order.payment;
  if (providerStatus !== "failure" || !invoiceId || modifiedAt === undefined)
    return undefined;
  try {
    const event = await orderCollection()
      .doc(order.id)
      .collection("activity")
      .doc(`mono-${invoiceId}-${modifiedAt}-failure`)
      .get();
    return (event.data() as OrderEvent | undefined)?.mono?.failureCode;
  } catch {
    return undefined;
  }
}
