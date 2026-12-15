import "server-only";
import { tracking } from "@/content/tracking";
import { findVariant } from "@/domain/catalog";
import { customerSearchTerm } from "@/domain/customer-directory";
import { formatMoney } from "@/lib/format-money";
import { cartPromoSets } from "../catalog/promo-sets";
import { storefrontCaviar } from "../catalog/storefront";
import { firebaseAdminDatabase } from "../firestore";
import { sendTopicMessage, type TopicMessage } from "../notify/telegram";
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

const oneLine = (value: string) => value.replace(/\s+/g, " ").trim();

function ticket(
  row: FollowupIncident,
  id: string,
  products: Awaited<ReturnType<typeof storefrontCaviar>>,
  sets: Awaited<ReturnType<typeof cartPromoSets>>,
): TopicMessage {
  const payment = {
    online: "Карткою онлайн",
    transfer: "Переказ за реквізитами",
    invoice: "Рахунок для компанії",
  };
  const control = id.startsWith("NP-TEST-");
  const footer = control
    ? "Звірте ID з технічним сповіщенням вище й видаліть контрольне повідомлення."
    : [
        "Перевірте останні замовлення в адмін-панелі.",
        "Якщо замовлення досі немає, за потреби зателефонуйте покупцю й запропонуйте допомогу з оформленням.",
        "Видаліть це повідомлення протягом 7 днів.",
      ].join("\n");

  const lines: { text: string; bold?: true }[] = [];
  if (control) lines.push({ text: testNotice }, { text: "" });
  lines.push(
    { text: "🔴 Помилка оформлення. Замовлення не сформовано", bold: true },
    { text: `Інцидент: ${id}` },
    { text: `Мова: ${row.locale.toUpperCase()}` },
    { text: `Збій о ${kyivTime(row.firstAt)} за Києвом` },
    { text: `Етап: ${row.stage}` },
    { text: `Звірено о ${kyivTime(Date.now())} за Києвом` },
    { text: "Відповідного замовлення не знайдено." },
    { text: "" },
    { text: `Покупець: ${oneLine(row.contact.name)}`, bold: true },
    { text: `Телефон: ${oneLine(row.contact.phone)}`, bold: true },
    { text: `Email: ${oneLine(row.contact.email)}`, bold: true },
    { text: "" },
    { text: "Доставка з форми", bold: true },
    ...row.destination
      .split(" · ")
      .map((text) => ({ text: oneLine(text), bold: true as const })),
    { text: "" },
    { text: `Оплата: ${payment[row.payment]}`, bold: true },
    { text: `Сума у формі: ${formatMoney(row.totalMinor, "ua")}`, bold: true },
    { text: "" },
    { text: "Кошик", bold: true },
  );

  let remaining =
    4096 -
    lines.reduce((size, line) => size + line.text.length + 1, 0) -
    footer.length -
    2;
  for (const [index, line] of row.items.entries()) {
    const match = findVariant(products, line.variantId);
    const label = match
      ? `${match.product.name}, ${match.variant.weightGrams} г`
      : (sets.find((s) => s.variantId === line.variantId)?.name ??
        line.variantId);
    const text = `• ${oneLine(label)} × ${line.quantity}`;
    const omitted = `Ще позицій: ${row.items.length - index}`;
    if (
      text.length +
        1 +
        (index < row.items.length - 1 ? omitted.length + 1 : 0) >
      remaining
    ) {
      lines.push({ text: omitted });
      break;
    }
    lines.push({ text, bold: true });
    remaining -= text.length + 1;
  }

  const entities: TopicMessage["entities"] = [];
  let offset = 0;
  const text = lines
    .map((line) => {
      if (line.bold && line.text)
        entities.push({ type: "bold", offset, length: line.text.length });
      offset += line.text.length + 1;
      return line.text;
    })
    .join("\n");
  return { text: text + "\n\n" + footer, entities };
}

async function currentProductionFollowupEnabled() {
  if (process.env.APP_ENV !== "production") return true;
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 32)
    throw new Error("Checkout follow-up production check is not configured");
  const response = await fetch(
    new URL("/api/internal/checkout-delivery-test", tracking.google.origin),
    {
      headers: { Authorization: `Bearer ${secret}` },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    },
  );
  if (response.status === 404) return false;
  if (!response.ok)
    throw new Error("Checkout follow-up production check failed");
  const { enabled } = await response.json();
  if (typeof enabled !== "boolean")
    throw new Error("Checkout follow-up production check is invalid");
  return enabled;
}

export async function checkDeliveryIncident(id: string) {
  if (!incidentIdPattern.test(id)) return;
  const db = firebaseAdminDatabase();
  const ref = db.collection(incidentCollection).doc(id);
  const initial = (await ref.get()).data() as FollowupIncident | undefined;
  if (!initial || !["pending", "sending"].includes(initial.state)) return;
  let active = followupEnabled();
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
  const sets =
    products && initial.items.some((l) => l.variantId.startsWith("promo-"))
      ? await cartPromoSets(products).catch(() => [])
      : [];
  if (products) active = await currentProductionFollowupEnabled();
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
    if (!active || !followupEnabled()) {
      tx.update(ref, { state: "disabled" });
      return;
    }
    if (at >= row.firstAt + followupWindow) {
      tx.update(ref, { state: "expired" });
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
  const result = await sendTopicMessage(
    process.env.TELEGRAM_TOPIC_ERROR?.trim(),
    ticket(claim.row, id, products ?? [], sets),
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
