import { ownerOrderFields } from "../mail/templates";
import { queueOwnerMail } from "../mail/jobs";
import { assertMonoReady } from "../payments/mono";
import "server-only";
import { createHash } from "node:crypto";
import type { CheckoutInput } from "@/domain/checkout";
import type { CartLine } from "@/domain/cart";
import { cartSummary, validCartItems } from "@/domain/cart";
import { readOrderCatalog, orderPositions } from "./order-lines";

import {
  reserveStock,
  consumeStock,
  consumedBatches,
} from "@/domain/checkout-stock";
import {
  contactIdentity,
  unpaidCapacity,
  unpaidLimits,
  unpaidOutstanding,
} from "@/domain/checkout-limits";
import {
  promotionAllows,
  promotionEligibleSubtotal,
  promotionTotals,
  promotionUsable,
  type Promotion,
} from "@/domain/promotion";
import {
  contactLookupTerms,
  customerLookupKey,
  customerLookupKeys,
  type CustomerSummary,
} from "@/domain/customer-directory";
import { kyivDate } from "@/domain/inquiry";
import {
  orderNumberLookupTerms,
  orderStockLines,
  type Order,
} from "@/domain/orders";
import type { Attribution } from "@/domain/attribution";
import type { Locale } from "@/i18n/routing";
import { catalogSupport } from "@/lib/catalog-collections";
import { firebaseAdminDatabase } from "../firestore";
import { checkoutOrderId, orderCollection, orderData } from "../orders/storage";
import { freshCaviar } from "../catalog/storefront";
import { writeCatalogRecord, writeInventory } from "../catalog/projection";
import { promoCheckoutEnabled } from "../catalog/promo-enabled";
import {
  promoCampaignOpen,
  readPromoCampaign,
} from "../catalog/promo-campaign";
import { refreshStockCatalog, type CatalogStockChange } from "../catalog/stale";
import { resolveOrderDelivery } from "../delivery/resolve";
import { promotionBook, campaign } from "../promotions/storage";

export const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
export class CheckoutFailure extends Error {
  constructor(
    readonly code:
      | "STOCK"
      | "PROMO"
      | "DELIVERY"
      | "CONFLICT"
      | "LIMIT"
      | "DISABLED"
      | "UNPAID",
    readonly detail?:
      | "outstanding"
      | "contact"
      | "invalid_cart"
      | "stock"
      | "product_unavailable"
      | "set_unavailable"
      | "set_price_changed"
      | "set_changed"
      | "subtotal_changed"
      | "total_changed"
      | "cart_limit",
  ) {
    super(code);
  }
}
/**
 * Unpaid orders still holding stock. Read outside the order transaction: a query
 * inside it would lock every unpaid order against staff edits, and the limit only
 * needs to be roughly right, not serialised. Equality filters only, so Firestore
 * serves it by merging single-field indexes and no composite index is needed.
 */
async function outstandingUnpaid(db: FirebaseFirestore.Firestore) {
  const snapshot = await orderCollection(db)
    .where("payment.method", "==", "iban")
    .where("payment.status", "==", "pending")
    .where("inventoryState", "==", "consumed")
    .select("status", "totalMinor")
    .limit(200)
    .get();
  return unpaidOutstanding(
    snapshot.docs.map((doc) => ({
      status: doc.get("status"),
      totalMinor: doc.get("totalMinor"),
    })),
  );
}
export type OrderInput = {
  contact: CheckoutInput;
  items: CartLine[];
  promoCode?: string;
  locale: Locale;
  expectedSubtotalMinor: number;
  expectedTotalMinor: number;
  /** First-touch channel, read from the visitor's cookie by the route. */
  attribution?: Attribution;
};
export async function createOrder(
  input: OrderInput,
  key: string,
  address: string,
) {
  const db = firebaseAdminDatabase();
  const id = checkoutOrderId(key);
  const ref = orderCollection(db).doc(id);
  const { attribution, ...identity } = input;
  // The channel is deliberately outside the fingerprint: the same cart retried
  // after a different landing page is the same order, not a conflicting one.
  void attribution;
  const fingerprint = digest(JSON.stringify(identity));
  const before = orderData(await ref.get());
  if (before) {
    if (before.fingerprint !== fingerprint)
      throw new CheckoutFailure("CONFLICT");
    return { ...before, replayed: true as const };
  }
  if (
    process.env.CHECKOUT_ENABLED !== "true" ||
    process.env.CATALOG_SOURCE !== "firestore"
  )
    throw new CheckoutFailure("DISABLED");
  if (!validCartItems(input.items) || !input.items.length)
    throw new CheckoutFailure("STOCK", "invalid_cart");
  const includesSets = input.items.some((l) =>
    l.variantId.startsWith("promo-"),
  );
  if (
    includesSets &&
    (!promoCheckoutEnabled() || !promoCampaignOpen(await readPromoCampaign()))
  )
    throw new CheckoutFailure("STOCK", "set_unavailable");
  const online = input.contact.payment === "online";
  if (online) assertMonoReady();
  // Cheapest refusal first: before the carrier lookup and the transaction.
  if (
    !online &&
    !unpaidCapacity(await outstandingUnpaid(db), input.expectedTotalMinor)
  )
    throw new CheckoutFailure("UNPAID", "outstanding");
  if (!(await resolveOrderDelivery(input.contact)))
    throw new CheckoutFailure("DELIVERY");
  const publicProducts = await freshCaviar(input.locale);
  const promoRef =
    input.promoCode && input.items.some((l) => l.version === undefined)
      ? promotionBook().collection("codes").doc(input.promoCode)
      : null;
  let stockChanges: CatalogStockChange[] = [];
  const created = await db.runTransaction(async (tx) => {
    stockChanges = [];
    const existing = orderData(await tx.get(ref));
    if (existing) {
      if (existing.fingerprint !== fingerprint)
        throw new CheckoutFailure("CONFLICT");
      return { ...existing, replayed: true as const };
    }
    const delivery = await resolveOrderDelivery(input.contact, tx);
    if (!delivery) throw new CheckoutFailure("DELIVERY");
    const catalog = await readOrderCatalog(
      tx,
      db,
      input.items,
      publicProducts,
      input.locale,
    );
    if (typeof catalog === "string")
      throw new CheckoutFailure("STOCK", catalog);
    const { currentRecords, products, sets } = catalog;
    const summary = cartSummary(input.items, products, sets);
    const now = Date.now();
    const budgetRef = db
      .collection(`checkoutLimits`)
      .doc(digest(`${address}:${Math.floor(now / 3600000)}`));
    const email = input.contact.email.trim().toLowerCase();
    const contactRefs = online
      ? []
      : [`email:${contactIdentity(email)}`, `phone:${input.contact.phone}`].map(
          (contact) =>
            db
              .collection("checkoutLimits")
              .doc(digest(`unpaid:${contact}:${kyivDate()}`)),
        );
    if (!summary.canCheckout) {
      if (summary.overLimit) throw new CheckoutFailure("STOCK", "cart_limit");
      const id = summary.unavailable[0];
      const set = sets.find((s) => s.variantId === id);
      if (set) {
        const line = input.items.find((item) => item.variantId === id)!;
        if (line.priceMinor !== set.priceMinor)
          throw new CheckoutFailure("STOCK", "set_price_changed");
        if (line.version !== set.version)
          throw new CheckoutFailure("STOCK", "set_changed");
        if (set.manualOutOfStock)
          throw new CheckoutFailure("STOCK", "set_unavailable");
      }
      throw new CheckoutFailure("STOCK", "stock");
    }
    const promo = promoRef ? (await tx.get(promoRef)).data() : undefined;
    if (
      promoRef &&
      (!promotionUsable(promo, now) || promo?.campaign !== campaign)
    )
      throw new CheckoutFailure("PROMO");
    const promotion: Promotion | null = promo
      ? {
          code: input.promoCode!,
          percent: Number(promo.percent),
          excludedProductIds: Array.isArray(promo.excludedProductIds)
            ? promo.excludedProductIds
            : ["trout"],
          ...(Array.isArray(promo.productIds) && {
            productIds: promo.productIds,
          }),
        }
      : null;
    const eligible = promotionEligibleSubtotal(
      input.items,
      products,
      promotion,
    );
    const totals = promotionTotals(summary.subtotalMinor, promotion, eligible);
    if (summary.subtotalMinor !== input.expectedSubtotalMinor)
      throw new CheckoutFailure("STOCK", "subtotal_changed");
    if (totals.totalMinor !== input.expectedTotalMinor || totals.totalMinor < 1)
      throw new CheckoutFailure("STOCK", "total_changed");
    const budget = await tx.get(budgetRef);
    if (Number(budget.get("count") ?? 0) >= 10)
      throw new CheckoutFailure("LIMIT");
    // Per mailbox and per phone: stops one address being flooded with order
    // letters. A script inventing contacts passes this and meets the shop-wide
    // limit above instead.
    const contactCounts = contactRefs.length
      ? (await tx.getAll(...contactRefs)).map((snap) =>
          Number(snap.get("count") ?? 0),
        )
      : [];
    if (contactCounts.some((count) => count >= unpaidLimits.perContactDaily))
      throw new CheckoutFailure("UNPAID", "contact");
    const matches = await tx.get(
      db
        .collection("customers")
        .where(
          "lookupKeys",
          "array-contains",
          customerLookupKey("all", `email:${email}`),
        )
        .limit(1),
    );
    const customerRef =
      matches.docs[0]?.ref ??
      db.collection("customers").doc(digest(`email:${email}`));
    const previous = matches.docs[0] ?? (await tx.get(customerRef));
    if (includesSets && !promoCampaignOpen(catalog.campaign))
      throw new CheckoutFailure("STOCK", "set_unavailable");
    const customerBefore = previous.data() as CustomerSummary | undefined;
    const customer: CustomerSummary = {
      id: customerRef.id,
      name: customerBefore?.name ?? input.contact.name.trim(),
      email: customerBefore?.email ?? email,
      phone: customerBefore?.phone ?? input.contact.phone,
      type:
        customerBefore?.type ??
        (input.contact.payment === "invoice" ? "corporate" : "retail"),
      orderCount: (customerBefore?.orderCount ?? 0) + 1,
      sources: customerBefore?.sources ?? [],
      lastInteractionAt: now,
    };
    const order: Order = {
      id,
      number: `CB-${new Date(now).toISOString().slice(0, 10).replaceAll("-", "")}-${id.slice(0, 8).toUpperCase()}`,
      createdAt: now,
      revision: 1,
      locale: input.locale,
      customer: {
        id: customerRef.id,
        name: input.contact.name.trim(),
        email,
        phone: input.contact.phone,
        type: customer.type,
      },
      type: online
        ? "online"
        : input.contact.payment === "invoice"
          ? "corporate"
          : "iban",
      status: "new",
      payment: { method: online ? "online" : "iban", status: "pending" },
      inventoryState: online ? "reserved" : "consumed",
      mail: online ? {} : { created: "pending" },
      accessHash: digest(key),
      fingerprint,
      expiresAt: now + 20 * 60000,
      subtotalMinor: summary.subtotalMinor,
      ...totals,
      ...(promotion &&
        totals.discountMinor > 0 && {
          promotion: { code: promotion.code, percent: promotion.percent },
        }),
      ...orderPositions(input.items, catalog, input.locale),
      delivery: {
        method: input.contact.delivery,
        ...delivery,
        ...(input.contact.delivery === "courier" &&
          input.contact.courierComment?.trim() && {
            courierComment: input.contact.courierComment.trim(),
          }),
        ...(input.contact.comment.trim() && {
          comment: input.contact.comment.trim(),
        }),
      },
    };
    let eligibleBefore = 0;
    if (order.promotion)
      for (const line of order.lines) {
        if (!promotionAllows(line.kind ?? "caviar", line.productId, promotion))
          continue;
        const gross = line.quantity * line.unitPriceMinor;
        line.discountMinor =
          Math.round(
            ((eligibleBefore + gross) * order.promotion.percent) / 100,
          ) - Math.round((eligibleBefore * order.promotion.percent) / 100);
        eligibleBefore += gross;
      }
    for (const line of order.lines) {
      if (line.kind === "promo-sets")
        tx.set(
          db
            .collection(catalogSupport.historicalReferences)
            .doc(`promo-sets-${line.productId}`),
          { orders: true },
          { merge: true },
        );
    }
    const stockLines = orderStockLines(order);
    for (const record of currentRecords) {
      for (const line of stockLines.filter(
        (line) => line.productId === record.id,
      )) {
        const stock = record.data.stock[line.variantId];
        if (
          !stock ||
          stock.quantity === null ||
          stock.quantity - stock.reserved < line.quantity
        )
          throw new CheckoutFailure("STOCK", "stock");
        const reserved = reserveStock(stock, line.quantity, kyivDate());
        const after = online
          ? reserved
          : consumeStock(reserved, line.quantity, kyivDate());
        if (!online) line.batches = consumedBatches(stock, after);
        stockChanges.push({ variantId: line.variantId, before: stock, after });
        record.data.stock[line.variantId] = after;
        tx.set(
          db
            .collection(catalogSupport.historicalReferences)
            .doc(`pack-${line.variantId}`),
          { orders: true },
          { merge: true },
        );
      }
      record.revision++;
      writeCatalogRecord(tx, db, "caviar", record);
      writeInventory(tx, db, record);
      tx.set(
        db
          .collection(catalogSupport.historicalReferences)
          .doc(`caviar-${record.id}`),
        { orders: true },
        { merge: true },
      );
    }
    if (promoRef && totals.discountMinor > 0)
      tx.update(
        promoRef,
        online
          ? // Held only as long as the invoice can still be paid; past that the
            // buyer gets the code back rather than losing it to an abandoned page.
            { reservedBy: id, reservedUntil: now + 20 * 60000 }
          : { consumedBy: id, consumedAt: now },
      );
    if (!online)
      queueOwnerMail(
        tx,
        db,
        id,
        "order",
        ownerOrderFields(order),
        new URL(
          `/admin/orders/${id}`,
          process.env.SITE_URL ?? "https://caviar.net.ua",
        ).href,
      );
    tx.create(ref, {
      ...order,
      // Costs no extra write: the channel rides along on the order itself.
      ...(input.attribution && { attribution: input.attribution }),
      lookupKeys: [
        ...contactLookupTerms(order.customer),
        ...orderNumberLookupTerms(order.number),
      ],
      privacyConsent: { at: now, accepted: true },
      marketingConsent: false,
    });
    tx.set(
      customerRef,
      { ...customer, lookupKeys: customerLookupKeys(customer) },
      { merge: true },
    );
    tx.create(customerRef.collection("activity").doc(id), {
      kind: "order",
      occurredAt: now,
      subject: order.number,
      totalMinor: order.totalMinor,
      orderId: id,
    });
    tx.create(ref.collection("activity").doc("created"), {
      at: now,
      actor: { uid: "storefront" },
      action: "status",
      from: "new",
      to: "new",
    });
    tx.set(budgetRef, {
      count: Number(budget.get("count") ?? 0) + 1,
      expiresAt: now + 7200000,
    });
    contactRefs.forEach((limitRef, index) =>
      tx.set(limitRef, {
        count: contactCounts[index]! + 1,
        expiresAt: now + 2 * 86400000,
      }),
    );
    if (!online)
      tx.create(ref.collection("notifications").doc("created"), {
        state: "pending",
        at: now,
      });
    return order;
  });
  await refreshStockCatalog(stockChanges);
  return created;
}
