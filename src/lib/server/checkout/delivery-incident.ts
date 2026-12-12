import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import type { CartLine } from "@/domain/cart";
import type { CheckoutInput } from "@/domain/checkout";
import type { Locale } from "@/i18n/routing";
import type { DirectoryFailure } from "../delivery/directory-client";
import { firebaseAdminDatabase } from "../firestore";
import { logCommerce } from "../observability";
import { sendTopicMessage } from "../notify/telegram";
import { checkoutOrderId } from "../orders/storage";

export const incidentIdPattern = /^NP-(?:TEST-)?[0-9A-F]{18}$/;
export const followupDelay = 30 * 60_000;
export const followupWindow = 2 * 3600_000;
export const incidentCollection = "checkoutDeliveryIncidents";
export const incidentGroups = "checkoutDeliveryGroups";
export const testNotice = "[TEST] ТЕСТОВЕ СПОВІЩЕННЯ";
export const followupEnabled = () =>
  process.env.CHECKOUT_DELIVERY_FOLLOWUP_ENABLED === "true";
export const kyivTime = (at: number) =>
  new Intl.DateTimeFormat("uk-UA", {
    timeZone: "Europe/Kyiv",
    hour: "2-digit",
    minute: "2-digit",
  }).format(at);

export function basketKey(items: CartLine[]) {
  return JSON.stringify(
    items
      .map(({ variantId, quantity }) => [variantId, quantity] as const)
      .sort(([a], [b]) => a.localeCompare(b, "en")),
  );
}

export type IncidentInput = {
  key: string;
  control?: true;
  locale: Locale;
  contact: CheckoutInput;
  items: CartLine[];
  totalMinor: number;
};

export type FollowupIncident = {
  firstAt: number;
  lastAt: number;
  dueAt: number;
  failures: number;
  attempts: number;
  state: string;
  queued: boolean;
  publishLeaseUntil: number;
  orderId: string;
  lastOrderId?: string;
  locale: Locale;
  stage: string;
  contact: Pick<CheckoutInput, "name" | "phone" | "email">;
  destination: string;
  payment: NonNullable<CheckoutInput["payment"]>;
  items: CartLine[];
  totalMinor: number;
  nextAt?: number;
  sendingAt?: number;
};

const stages = {
  getCities: "перевірка міста",
  getWarehouses: "перевірка відділення",
  getStreet: "перевірка вулиці",
  cache: "перевірка записів довідника",
};
const reasons: Record<string, string> = {
  timeout: "таймаут",
  deadline: "вичерпано час перевірки",
  network: "помилка мережі",
  configuration: "відсутня конфігурація",
  provider_response: "відмова НП",
  carrier_limit: "ліміт НП",
  expired: "запис довідника застарів",
  unconfirmed: "запис не підтверджено",
  storage: "довідник недоступний",
  invalid_response: "некоректна відповідь НП",
};

export function followupProblem(id: string, reason: string) {
  logCommerce("error", "checkout.followup_unavailable", {
    incident: id,
    reason,
  });
}

function formSnapshot(input: IncidentInput) {
  const contact = input.contact;
  return {
    locale: input.locale,
    contact: { name: contact.name, email: contact.email, phone: contact.phone },
    destination: [
      contact.delivery === "branch" ? "Відділення" : "Кур’єр",
      contact.city,
      contact.delivery === "branch"
        ? contact.address
        : [
            [contact.street, contact.house].join(", "),
            contact.apartment && "кв. " + contact.apartment,
            contact.entrance && "під’їзд " + contact.entrance,
            contact.floor && "поверх " + contact.floor,
            contact.courierComment &&
              "Коментар кур’єру: " + contact.courierComment,
          ]
            .filter(Boolean)
            .join(" · "),
    ].join(" · "),
    payment: contact.payment ?? ("online" as const),
    items: input.items.map(({ variantId, quantity }) => ({
      variantId,
      quantity,
    })),
    totalMinor: input.totalMinor,
  };
}

const contactBasketId = (fields: unknown[]) =>
  createHash("sha256").update(JSON.stringify(fields)).digest("hex");

async function saveIncident(
  id: string,
  input: IncidentInput,
  stage: string,
  at: number,
) {
  const db = firebaseAdminDatabase();
  const groups = db.collection(incidentGroups);
  const basket = basketKey(input.items);
  const group = groups.doc(
    contactBasketId([input.control === true, input.contact.phone, basket]),
  );
  const legacy = groups.doc(
    contactBasketId([
      input.control === true,
      input.contact.email,
      input.contact.phone,
      basket,
    ]),
  );
  const incidents = db.collection(incidentCollection);
  const orderId = checkoutOrderId(input.key);
  const form = formSnapshot(input);
  return db.runTransaction(async (tx) => {
    const current = (await tx.get(group)).data();
    const pointer = current ?? (await tx.get(legacy)).data();
    const now = Date.now();
    const publishLeaseUntil = now + 60_000;
    if (pointer && at < pointer.firstAt + followupWindow) {
      const ref = incidents.doc(pointer.id);
      const previous = (await tx.get(ref)).data() as
        FollowupIncident | undefined;
      const newCheckout =
        previous?.state === "resolved" &&
        at >= previous.lastAt &&
        orderId !== previous.orderId &&
        orderId !== previous.lastOrderId;
      if (previous && !newCheckout) {
        const publish =
          !previous.queued &&
          previous.state === "pending" &&
          previous.publishLeaseUntil <= now;
        tx.update(ref, {
          ...(publish && { publishLeaseUntil }),
          ...(previous.state === "pending" &&
            at >= previous.lastAt && { ...form, lastOrderId: orderId }),
          lastAt: Math.max(at, previous.lastAt),
          failures: previous.failures + 1,
        });
        if (!current) tx.set(group, pointer);
        return { id: ref.id, first: false, publish, dueAt: previous.dueAt };
      }
    }
    const expiresAt = new Date(at + 7 * 86400_000);
    const dueAt = at + followupDelay;
    const row: FollowupIncident = {
      ...form,
      firstAt: at,
      lastAt: at,
      dueAt,
      failures: 1,
      attempts: 0,
      state: "pending",
      queued: false,
      publishLeaseUntil,
      orderId,
      stage,
    };
    tx.create(incidents.doc(id), { ...row, expiresAt });
    tx.set(group, { id, firstAt: at, expiresAt });
    return { id, first: true, publish: true, dueAt };
  });
}

async function withinPublishBudget(work: Promise<unknown>) {
  const controller = new AbortController();
  try {
    await Promise.race([
      work,
      pause(4000, undefined, { signal: controller.signal }).then(() => {
        throw new Error("Checkout follow-up publish timed out");
      }),
    ]);
  } finally {
    controller.abort();
  }
}

async function publish(id: string, dueAt: number) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const { enqueueFollowup } = await import("./followup-queue");
      await withinPublishBudget(enqueueFollowup(id, dueAt));
      await withinPublishBudget(
        firebaseAdminDatabase()
          .collection(incidentCollection)
          .doc(id)
          .update({ queued: true }),
      );
      return;
    } catch {
      if (attempt < 2) await pause(200 * (attempt + 1));
    }
  }
  followupProblem(id, "queue_unconfirmed");
  await withinPublishBudget(
    firebaseAdminDatabase()
      .collection(incidentCollection)
      .doc(id)
      .update({ publishLeaseUntil: 0 }),
  ).catch(() => {});
}

function logFailure(
  id: string,
  input: IncidentInput,
  error: DirectoryFailure,
  at: number,
) {
  const stage = stages[error.method];
  logCommerce(
    "error",
    "checkout.delivery_unavailable",
    {
      incident: id,
      timeKyiv: kyivTime(at),
      locale: input.locale,
      delivery: input.contact.delivery,
      stage,
      method: error.method,
      reason: error.reason,
      retried: error.retried,
      checkoutStatus: 503,
      providerStatus: error.providerStatus,
      providerCode: error.providerCode ? "NP-" + error.providerCode : null,
    },
    { alert: false },
  );
}

async function technicalNotice(
  id: string,
  input: IncidentInput,
  error: DirectoryFailure,
  at: number,
  throttleKey?: string,
) {
  const stage = stages[error.method];

  const text = [
    ...(input.control ? [testNotice] : []),
    "🔴 Checkout · не вдалося підтвердити доставку",
    `${id} · ${kyivTime(at)} за Києвом · ${input.locale.toUpperCase()}`,
    `${stage} · ${error.method} · ${reasons[error.reason] ?? "помилка HTTP"} · автоматичний повтор: ${error.retried ? "так" : "ні"}.`,
    `Checkout HTTP 503 · НП HTTP: ${error.providerStatus ?? "відповіді немає"} · код НП: ${error.providerCode ?? "відсутній"}.`,
  ].join("\n");
  const result = await sendTopicMessage(
    process.env.TELEGRAM_TOPIC_ERROR,
    text,
    throttleKey,
  );
  if (result.state !== "sent")
    logCommerce(
      "warn",
      "checkout.followup_unavailable",
      { incident: id, reason: "errors_" + result.state },
      { alert: false },
    );
}

export async function recordDeliveryFailure(
  input: IncidentInput,
  error: DirectoryFailure,
  at: number,
) {
  const id =
    (input.control ? "NP-TEST-" : "NP-") +
    randomBytes(9).toString("hex").toUpperCase();
  const fallbackKey = "checkout.delivery_unavailable:" + error.method;
  if (!followupEnabled()) {
    logFailure(id, input, error, at);
    await technicalNotice(id, input, error, at, fallbackKey);
    return id;
  }

  const timer = setTimeout(
    () => followupProblem(id, "incident_write_slow"),
    8000,
  );
  let saved: Awaited<ReturnType<typeof saveIncident>>;
  try {
    saved = await saveIncident(id, input, stages[error.method], at);
  } catch {
    followupProblem(id, "incident_write_failed");
    logFailure(id, input, error, at);
    await technicalNotice(id, input, error, at, fallbackKey);
    return id;
  } finally {
    clearTimeout(timer);
  }
  logFailure(saved.id, input, error, at);
  await Promise.all([
    saved.first && technicalNotice(saved.id, input, error, at, saved.id),
    saved.publish && publish(saved.id, saved.dueAt),
  ]);
  return saved.id;
}
