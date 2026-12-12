import "server-only";
import { createHash, createHmac, randomBytes } from "node:crypto";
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

async function saveIncident(
  id: string,
  input: IncidentInput,
  stage: string,
  at: number,
  identity: string,
) {
  const db = firebaseAdminDatabase();
  const contact = input.contact;
  const group = db.collection("checkoutDeliveryGroups").doc(identity);
  const incidents = db.collection(incidentCollection);
  const now = Date.now();
  const publishLeaseUntil = now + 60_000;
  return db.runTransaction(async (tx) => {
    const current = (await tx.get(group)).data();
    if (current && at < current.firstAt + followupWindow) {
      const ref = incidents.doc(current.id);
      const previous = (await tx.get(ref)).data() as
        FollowupIncident | undefined;
      if (previous) {
        const publish =
          !previous.queued &&
          previous.state === "pending" &&
          previous.publishLeaseUntil <= now;
        tx.update(ref, {
          ...(publish && { publishLeaseUntil }),
          lastAt: Math.max(at, previous.lastAt),
          failures: previous.failures + 1,
        });
        return {
          id: ref.id,
          first: false,
          publish,
          dueAt: previous.dueAt,
        };
      }
    }
    const expiresAt = new Date(at + 7 * 86400_000);
    const dueAt = at + followupDelay;
    const row: FollowupIncident = {
      firstAt: at,
      lastAt: at,
      dueAt,
      failures: 1,
      attempts: 0,
      state: "pending",
      queued: false,
      publishLeaseUntil,
      orderId: checkoutOrderId(input.key),
      stage,
      locale: input.locale,
      contact: {
        name: contact.name,
        email: contact.email,
        phone: contact.phone,
      },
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
      payment: contact.payment ?? "online",
      items: input.items.map(({ variantId, quantity }) => ({
        variantId,
        quantity,
      })),
      totalMinor: input.totalMinor,
    };
    tx.create(incidents.doc(id), { ...row, expiresAt });
    tx.set(group, { id, firstAt: at, expiresAt });
    return { id, first: true, publish: true, dueAt };
  });
}

async function publish(id: string, dueAt: number) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const { enqueueFollowup } = await import("./followup-queue");
      await enqueueFollowup(id, dueAt);
      await firebaseAdminDatabase()
        .collection(incidentCollection)
        .doc(id)
        .update({ queued: true });
      return;
    } catch {
      if (attempt < 2) await pause(200 * (attempt + 1));
    }
  }
  followupProblem(id, "queue_unconfirmed");
  await firebaseAdminDatabase()
    .collection(incidentCollection)
    .doc(id)
    .update({ publishLeaseUntil: 0 })
    .catch(() => {});
}

function logFailure(
  id: string,
  input: IncidentInput,
  error: DirectoryFailure,
  at: number,
  alias?: string,
) {
  const stage = stages[error.method];
  logCommerce(
    "error",
    "checkout.delivery_unavailable",
    {
      incident: id,
      ...(alias && { attempt: alias }),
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
    ...(input.control ? ["🧪 КОНТРОЛЬНА ПОДІЯ · вигадані дані"] : []),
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
  const identity = createHash("sha256")
    .update(
      JSON.stringify([
        input.control === true,
        input.contact.email,
        input.contact.phone,
        basketKey(input.items),
      ]),
    )
    .digest("hex");
  const secret = process.env.CRON_SECRET;
  const nonce = secret
    ? createHmac("sha256", secret)
        .update(
          `checkout-delivery:${identity}:${Math.floor(at / followupWindow)}`,
        )
        .digest("hex")
        .slice(0, 18)
    : randomBytes(9).toString("hex");
  const id = (input.control ? "NP-TEST-" : "NP-") + nonce.toUpperCase();
  const fallbackKey = "checkout.delivery_unavailable:" + error.method;
  if (!followupEnabled()) {
    logFailure(id, input, error, at);
    await technicalNotice(id, input, error, at, fallbackKey);
    return id;
  }

  let fallback: Promise<void> | undefined;
  const reportWithoutStorage = () => {
    if (!fallback) {
      logFailure(id, input, error, at);
      fallback = technicalNotice(id, input, error, at, id);
    }
    return fallback;
  };
  // A stalled Firestore connection must not hold the Errors alert until the function times out.
  const timer = setTimeout(reportWithoutStorage, 1500);
  let saved: Awaited<ReturnType<typeof saveIncident>>;
  try {
    saved = await saveIncident(id, input, stages[error.method], at, identity);
  } catch {
    followupProblem(id, "incident_write_failed");
    await reportWithoutStorage();
    return id;
  } finally {
    clearTimeout(timer);
  }
  if (!fallback || saved.id !== id)
    logFailure(saved.id, input, error, at, fallback ? id : undefined);
  await Promise.all([
    fallback ??
      (saved.first && technicalNotice(saved.id, input, error, at, saved.id)),
    saved.publish && publish(saved.id, saved.dueAt),
  ]);
  return saved.id;
}
