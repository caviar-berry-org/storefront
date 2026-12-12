import "server-only";
import { findVariant } from "@/domain/catalog";
import { customerSearchTerm } from "@/domain/customer-directory";
import { formatMoney } from "@/lib/format-money";
import { storefrontCaviar } from "../catalog/storefront";
import { firebaseAdminDatabase } from "../firestore";
import { sendTopicMessage } from "../notify/telegram";
import { orderCollection, orderData } from "../orders/storage";
import {
  basketKey,
  incidentIdPattern,
  followupEnabled,
  followupProblem,
  followupWindow,
  incidentCollection,
  kyivTime,
  testNotice,
  type FollowupIncident,
} from "./delivery-incident";

export class FollowupRetry extends Error {
  constructor(readonly seconds: number) {
    super("Checkout follow-up pending");
  }
}

async function orderMatch(
  db: FirebaseFirestore.Firestore,
  tx: FirebaseFirestore.Transaction,
  row: FollowupIncident,
) {
  const orders = orderCollection(db);
  const ids = [...new Set([row.orderId, row.lastOrderId ?? row.orderId])];
  if (
    (await tx.getAll(...ids.map((id) => orders.doc(id)))).some(
      (doc) => doc.exists,
    )
  )
    return "resolved";
  const terms = [row.contact.email, row.contact.phone].map(customerSearchTerm);
  const limit = 12;
  const matches = await Promise.all(
    terms.map((term) =>
      tx.get(
        orders
          .where("lookupKeys", "array-contains", term)
          .where("createdAt", ">=", row.firstAt - 60_000)
          .orderBy("createdAt", "desc")
          .limit(limit),
      ),
    ),
  );
  const candidates = new Map(
    matches.flatMap((result) =>
      result.docs.map((doc) => [doc.id, orderData(doc)!] as const),
    ),
  );
  if (!candidates.size) return null;
  const [order] = candidates.values();
  if (
    order &&
    candidates.size === 1 &&
    order.customer.email?.toLowerCase() === row.contact.email &&
    customerSearchTerm(order.customer.phone ?? "") === terms[1] &&
    basketKey(order.lines) === basketKey(row.items)
  )
    return "resolved";
  return "ambiguous";
}

function ticket(
  row: FollowupIncident,
  id: string,
  products: Awaited<ReturnType<typeof storefrontCaviar>>,
) {
  const lines = row.items.map((line) => {
    const match = findVariant(products, line.variantId);
    const label = match
      ? `${match.product.name}, ${match.variant.weightGrams} г`
      : line.variantId;
    return `${label} × ${line.quantity}`;
  });
  const payment = {
    online: "Карткою онлайн",
    transfer: "Переказ за реквізитами",
    invoice: "Рахунок для компанії",
  };
  const head = [
    ...(id.startsWith("NP-TEST-") ? [testNotice] : []),
    "🔴 Помилка оформлення · замовлення не сформовано",
    `${id} · ${row.locale.toUpperCase()} · перевірено о ${kyivTime(Date.now())} за Києвом`,
    `О ${kyivTime(row.firstAt)} не вдалося підтвердити доставку НП (${row.stage}). Відповідного замовлення не знайдено.`,
    `Покупець · ${row.contact.name} · ${row.contact.phone} · ${row.contact.email}`,
    `Доставка з форми · ${row.destination}`,
    `Обрана оплата · ${payment[row.payment]}`,
    `Сума у формі · ${formatMoney(row.totalMinor, "ua")}`,
  ].join("\n");
  const footer = id.startsWith("NP-TEST-")
    ? "Звірте ID з темою Errors і видаліть контрольне повідомлення."
    : "Перевірте останні замовлення в адмін-панелі. Якщо замовлення досі немає, за потреби зателефонуйте покупцю й запропонуйте допомогу з оформленням. Видаліть це повідомлення протягом 7 днів.";
  const cart = "Кошик · " + lines.join("\n");
  const budget = 4096 - head.length - footer.length - 4;
  return [
    head,
    cart.length <= budget ? cart : cart.slice(0, budget - 1) + "…",
    footer,
  ].join("\n\n");
}

export async function checkDeliveryIncident(id: string) {
  if (!incidentIdPattern.test(id)) return;
  const db = firebaseAdminDatabase();
  const ref = db.collection(incidentCollection).doc(id);
  const initial = (await ref.get()).data() as FollowupIncident | undefined;
  if (!initial || !["pending", "sending"].includes(initial.state)) return;
  const active = followupEnabled();
  const now = Date.now();
  if (
    active &&
    initial.state === "pending" &&
    now < (initial.nextAt ?? initial.dueAt)
  ) {
    throw new FollowupRetry(
      Math.ceil(((initial.nextAt ?? initial.dueAt) - now) / 1000),
    );
  }
  const products =
    active &&
    initial.state === "pending" &&
    now < initial.firstAt + followupWindow
      ? await storefrontCaviar("ua").catch(() => [])
      : undefined;
  const claim = await db.runTransaction(async (tx) => {
    const row = (await tx.get(ref)).data() as FollowupIncident | undefined;
    if (!row) return;
    const at = Date.now();
    if (row.state === "sending") {
      if (at - row.sendingAt! < 60_000) throw new FollowupRetry(60);
      tx.update(ref, { state: "unknown" });
      return "unknown";
    }
    if (row.state !== "pending") return;
    if (!followupEnabled() || at >= row.firstAt + followupWindow) {
      tx.update(ref, { state: followupEnabled() ? "expired" : "disabled" });
      return;
    }
    const due = row.nextAt ?? row.dueAt;
    if (at < due) throw new FollowupRetry(Math.ceil((due - at) / 1000));
    if (!products) throw new FollowupRetry(1);
    const match = await orderMatch(db, tx, row);
    if (match) {
      tx.update(ref, { state: match });
      return;
    }
    const attempts = row.attempts + 1;
    tx.update(ref, { state: "sending", sendingAt: at, attempts });
    return { row, attempts };
  });
  if (claim === "unknown") {
    followupProblem(id, "telegram_unknown");
    return;
  }
  if (claim === undefined) return;
  const ordersTopic = process.env.TELEGRAM_TOPIC_ORDER?.trim();
  const result = await sendTopicMessage(
    ordersTopic === process.env.TELEGRAM_TOPIC_ERROR?.trim()
      ? undefined
      : ordersTopic,
    ticket(claim.row, id, products ?? []),
  );
  if (
    result.state === "retry" &&
    claim.attempts < 3 &&
    Date.now() + result.afterSeconds * 1000 < initial.firstAt + followupWindow
  ) {
    await ref.update({
      state: "pending",
      nextAt: Date.now() + result.afterSeconds * 1000,
    });
    throw new FollowupRetry(result.afterSeconds);
  }
  const state = result.state === "retry" ? "rejected" : result.state;
  await ref.update({ state });
  if (state !== "sent") followupProblem(id, "telegram_" + state);
}
