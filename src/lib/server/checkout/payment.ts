import { queueOwnerMail } from "../mail/jobs";
import { ownerOrderFields } from "../mail/templates";
import { kyivDate } from "@/domain/inquiry";
import "server-only";
import { FieldValue } from "firebase-admin/firestore";
import type { MonoInvoice, MonoPaymentSource } from "@/domain/payment";
import { paymentTransition } from "@/domain/payment";
import { technicalFailureCodes } from "@/domain/unpaid-orders";
import {
  consumeStock,
  releaseStock,
  consumedBatches,
} from "@/domain/checkout-stock";
import type { CatalogRecord } from "@/domain/managed-catalog";
import {
  orderStockLines,
  isCheckoutOrderId,
  type Order,
  type OrderEvent,
  type PaymentStatus,
} from "@/domain/orders";
import { catalogCollections } from "@/lib/catalog-collections";
import { firebaseAdminDatabase } from "../firestore";
import { orderCollection, orderData } from "../orders/storage";
import { writeCatalogRecord, writeInventory } from "../catalog/projection";
import { refreshStockCatalog, type CatalogStockChange } from "../catalog/stale";
import { promotionBook } from "../promotions/storage";
import { createMonoInvoice, monoInvoiceStatus } from "../payments/mono";
import { errorLabel, logCommerce } from "../observability";
import { notify } from "../notify/telegram";
import { ownerTicket } from "../notify/ticket";

/**
 * A payment that can never match this order: the amount, currency or invoice
 * binding is wrong. Retrying cannot help, so the webhook must stop the provider
 * from redelivering it — and the attempt must be logged, because a mismatched
 * amount is a security event, not noise.
 */
export class PaymentRejected extends Error {
  constructor(
    readonly reason:
      | "reference"
      | "method"
      | "amount"
      | "currency"
      | "final-amount"
      | "invoice"
      | "invoice-state",
    readonly orderNumber?: string,
    readonly paymentStatus?: PaymentStatus,
  ) {
    super(`Payment rejected: ${reason}`);
  }
}

function orderPaymentLog(order: Order) {
  return {
    order: order.id,
    number: order.number,
    invoice: order.payment.invoiceId,
    provider: order.payment.providerStatus,
    status: order.payment.status,
  };
}

export async function ensureInvoice(order: Order) {
  if (
    order.payment.method !== "online" ||
    order.payment.status !== "pending" ||
    order.inventoryState !== "reserved"
  )
    return order;
  const db = firebaseAdminDatabase();
  const ref = orderCollection(db).doc(order.id);
  const claim = await db.runTransaction(async (tx) => {
    const current = orderData(await tx.get(ref));
    if (
      !current ||
      current.payment.invoiceState ||
      current.payment.status !== "pending"
    )
      return false;
    tx.update(ref, { "payment.invoiceState": "creating" });
    return true;
  });
  if (claim) {
    try {
      const invoice = await createMonoInvoice(
        order,
        `/${order.locale ?? "ua"}/order/${order.id}`,
      );
      await db.runTransaction(async (tx) => {
        const current = orderData(await tx.get(ref));
        if (
          !current ||
          (current.payment.invoiceId &&
            current.payment.invoiceId !== invoice.invoiceId)
        )
          throw new Error("Invoice conflict.");
        tx.update(ref, {
          "payment.invoiceId": invoice.invoiceId,
          "payment.pageUrl": invoice.pageUrl,
          ...(invoice.appUrl && { "payment.appUrl": invoice.appUrl }),
          "payment.invoiceState": "ready",
        });
      });
    } catch (error) {
      // A timeout may have created an invoice: never blindly create a second debit.
      logCommerce("error", "invoice.unknown", {
        ...orderPaymentLog(order),
        cause: errorLabel(error),
      });
      await ref.update({ "payment.invoiceState": "unknown" }).catch(() => {});
    }
  }
  return orderData(await ref.get())!;
}
export async function applyPayment(
  invoice: MonoInvoice,
  source: MonoPaymentSource,
) {
  const failureCode =
    invoice.status === "failure" &&
    typeof invoice.errCode === "string" &&
    /^\d{1,6}$/.test(invoice.errCode)
      ? invoice.errCode
      : undefined;
  const applied = await applyPaymentTransaction(invoice, source, failureCode);
  const technicalFailure =
    failureCode && technicalFailureCodes.has(failureCode);
  // Logged outside the transaction, because Firestore retries the callback on
  // contention; a replayed webhook that changes nothing must stay silent.
  if (applied.changed)
    logCommerce(
      applied.order.status === "dispute" || technicalFailure ? "error" : "warn",
      applied.order.status === "dispute"
        ? "payment.disputed"
        : technicalFailure
          ? "payment.provider_failure"
          : "payment.applied",
      {
        ...orderPaymentLog(applied.order),
        source,
        failureCode,
        amountMinor: applied.order.totalMinor,
        inventory: applied.order.inventoryState,
      },
    );
  await refreshStockCatalog(applied.stockChanges);
  if (applied.announced)
    void notify(
      "order",
      applied.order.number,
      ownerTicket(ownerOrderFields(applied.order)),
      {
        throttleKey: `${applied.order.id}-paid`,
        taxi: applied.order.delivery?.method === "taxi",
        disclose: true,
      },
    );
  return applied.order;
}

async function applyPaymentTransaction(
  invoice: MonoInvoice,
  source: MonoPaymentSource,
  failureCode: string | undefined,
) {
  if (!isCheckoutOrderId(invoice.reference))
    throw new PaymentRejected("reference");
  const db = firebaseAdminDatabase();
  const ref = orderCollection(db).doc(invoice.reference);
  return db.runTransaction(async (tx) => {
    const order = orderData(await tx.get(ref));
    // A missing order is treated as transient, never rejected: the provider must
    // keep redelivering rather than drop a payment we failed to read.
    if (!order) throw new Error("Order unavailable.");
    const reject = (reason: PaymentRejected["reason"]) =>
      new PaymentRejected(reason, order.number, order.payment.status);
    if (order.payment.method !== "online") throw reject("method");
    if (invoice.ccy !== 980) throw reject("currency");
    if (order.totalMinor !== invoice.amount) throw reject("amount");
    if (
      order.payment.invoiceId &&
      order.payment.invoiceId !== invoice.invoiceId
    )
      throw reject("invoice");
    if (
      !order.payment.invoiceId &&
      !["creating", "unknown"].includes(order.payment.invoiceState ?? "")
    )
      throw reject("invoice-state");
    if (
      invoice.status === "success" &&
      invoice.finalAmount !== undefined &&
      invoice.finalAmount !== order.totalMinor
    )
      throw reject("final-amount");
    const next = paymentTransition(
      order.payment.status,
      order.payment.modifiedAt ?? 0,
      invoice,
    );
    if (!next)
      return { order, changed: false, announced: false, stockChanges: [] };
    const changesInventory =
      order.inventoryState === "reserved" &&
      (next === "paid" || next === "failed" || next === "refunded");
    const snapshot = structuredClone({
      lines: order.lines,
      ...(order.inventoryLines && { inventoryLines: order.inventoryLines }),
    });
    const nextLines = orderStockLines(snapshot);
    const ids = [...new Set(nextLines.map((line) => line.productId))];
    const records = changesInventory
      ? (
          await tx.getAll(
            ...ids.map((id) =>
              db.collection(catalogCollections.caviar.records).doc(id),
            ),
          )
        ).map((snap) => snap.data() as CatalogRecord<"caviar"> | undefined)
      : [];
    const promoRef = order.promotion
      ? promotionBook().collection("codes").doc(order.promotion.code)
      : null;
    const promo = promoRef ? await tx.get(promoRef) : null;
    const eventId = `mono-${invoice.invoiceId}-${Date.parse(invoice.modifiedDate)}-${invoice.status}`;
    const eventRef = ref.collection("activity").doc(eventId);
    if ((await tx.get(eventRef)).exists)
      return { order, changed: false, announced: false, stockChanges: [] };
    const paidMail =
      next === "paid"
        ? await tx.get(ref.collection("notifications").doc("paid"))
        : null;
    let inventoryIssue = false;
    const stockChanges: CatalogStockChange[] = [];

    if (changesInventory) {
      try {
        for (const record of records) {
          if (!record) throw new Error("Reserved product missing.");
          for (const line of nextLines.filter(
            (line) => line.productId === record.id,
          )) {
            const stock = record.data.stock[line.variantId];
            if (!stock) throw new Error("Reserved stock missing.");
            const nextStock =
              next === "paid"
                ? consumeStock(stock, line.quantity, kyivDate())
                : releaseStock(stock, line.quantity);
            if (next === "paid")
              line.batches = consumedBatches(stock, nextStock);
            stockChanges.push({
              variantId: line.variantId,
              before: stock,
              after: nextStock,
            });
            record.data.stock[line.variantId] = nextStock;
          }
        }
      } catch (error) {
        if (next !== "paid") throw error;
        inventoryIssue = true;
      }
      if (!inventoryIssue)
        for (const record of records) {
          record!.revision++;
          writeCatalogRecord(tx, db, "caviar", record!);
          writeInventory(tx, db, record!);
        }
    }
    // A late success after released stock requires staff attention, never a false failure.
    const latePayment =
      next === "paid" &&
      (order.inventoryState === "released" || inventoryIssue);
    const now = Date.now();
    const payment = {
      ...order.payment,
      invoiceId: invoice.invoiceId,
      invoiceState: (order.payment.pageUrl
        ? "ready"
        : (order.payment.invoiceState ?? "ready")) as
        "ready" | "creating" | "unknown",
      status: next,
      providerStatus: invoice.status,
      modifiedAt: Date.parse(invoice.modifiedDate),
      ...(next === "paid" && { paidAt: now }),
    };
    const updated: Order = {
      ...order,
      payment,
      ...(!inventoryIssue && snapshot),
      revision: order.revision + 1,
      ...(changesInventory &&
        !inventoryIssue && {
          inventoryState:
            next === "paid" ? ("consumed" as const) : ("released" as const),
        }),
      ...((latePayment || next === "refunded") && {
        status: "dispute" as const,
      }),
    };
    if (next === "paid" && !paidMail?.exists)
      queueOwnerMail(
        tx,
        db,
        `${order.id}-paid`,
        "order",
        ownerOrderFields(updated),
        new URL(
          `/admin/orders/${order.id}`,
          process.env.SITE_URL ?? "https://caviar.net.ua",
        ).href,
        true,
      );
    tx.update(ref, {
      payment: updated.payment,
      ...(updated.inventoryLines
        ? { inventoryLines: updated.inventoryLines }
        : { lines: updated.lines }),
      inventoryState: updated.inventoryState,
      status: updated.status,
      revision: updated.revision,
      ...(next === "paid" && !paidMail?.exists && { "mail.paid": "pending" }),
    });
    if (
      promoRef &&
      promo?.get("reservedBy") === order.id &&
      ["paid", "failed", "refunded"].includes(next)
    )
      tx.update(
        promoRef,
        next === "paid"
          ? {
              consumedBy: order.id,
              consumedAt: now,
              reservedBy: FieldValue.delete(),
              reservedUntil: FieldValue.delete(),
            }
          : next === "failed" || next === "refunded"
            ? {
                reservedBy: FieldValue.delete(),
                reservedUntil: FieldValue.delete(),
              }
            : {},
      );
    tx.create(eventRef, {
      at: now,
      actor: { uid: "mono" },
      action: "payment",
      from: order.status,
      to: updated.status,
      mono: {
        status: invoice.status,
        source,
        ...(failureCode && { failureCode }),
      },
    } satisfies Omit<OrderEvent, "id">);
    if (next === "paid" && !paidMail?.exists)
      tx.create(ref.collection("notifications").doc("paid"), {
        state: "pending",
        at: now,
      });
    // `announced` is the condition that queued the staff letter above.
    return {
      order: updated,
      changed: true,
      announced: next === "paid" && !paidMail?.exists,
      stockChanges: inventoryIssue ? [] : stockChanges,
    };
  });
}
export async function reconcileOrder(
  order: Order,
  source: Exclude<MonoPaymentSource, "webhook" | "cancellation">,
  { alert = true }: { alert?: boolean } = {},
) {
  if (
    order.payment.method !== "online" ||
    !order.payment.invoiceId ||
    order.payment.status === "refunded"
  )
    return order;
  try {
    const invoice = await monoInvoiceStatus(order.payment.invoiceId);
    if (invoice.reference !== order.id) throw new PaymentRejected("reference");
    return await applyPayment(invoice, source);
  } catch (error) {
    logCommerce(
      "warn",
      "reconcile.unavailable",
      {
        ...orderPaymentLog(order),
        source,
        cause:
          error instanceof PaymentRejected ? error.reason : errorLabel(error),
      },
      { alert },
    );
    throw error;
  }
}
