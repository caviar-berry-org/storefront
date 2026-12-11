import "server-only";
import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
} from "node:crypto";
import { tracking } from "@/content/tracking";
import { parseConsent } from "@/domain/consent";
import { purchaseEcommerce, purchaseIdentifiers } from "@/domain/ecommerce";
import { isTestProduct } from "@/domain/catalog";
import type { Order } from "@/domain/orders";
import { siteEnvironment } from "@/lib/environment";
import { isRecord } from "./form-request";
import { firebaseAdminDatabase } from "./firestore";
import { canAccessOrder } from "./orders/access";
import { orderCollection, orderData } from "./orders/storage";

const hour = 60 * 60 * 1000;
export const purchaseContextMaxAge = 7 * 24 * 60 * 60;

type PurchaseContext = NonNullable<ReturnType<typeof purchaseIdentifiers>> & {
  grant: string;
  capturedAt: number;
};

type PurchaseSkipReason =
  | "disabled"
  | "grant_missing"
  | "identifiers_missing"
  | "context_missing"
  | "context_invalid"
  | "context_unavailable"
  | "order_unavailable"
  | "origin_mismatch"
  | "payment_not_confirmed"
  | "payment_timestamp_invalid"
  | "delivery_window_expired"
  | "items_ineligible"
  | "already_attempted"
  | "request_aborted"
  | "rate_limited"
  | "processing_failed";

export function logPurchaseSkip(
  stage: "checkout" | "receipt" | "delivery",
  reason: PurchaseSkipReason,
) {
  console.info(`[ga4.purchase] skipped ${stage} ${reason}`);
}

export function purchaseAnalyticsSecret(
  env: Record<string, string | undefined> = process.env,
) {
  if (env.GA4_PURCHASE_ENABLED !== "true" || !env.GA4_MP_API_SECRET?.trim())
    return undefined;
  const site = siteEnvironment(env);
  return site.production && site.url.origin === tracking.google.origin
    ? env.GA4_MP_API_SECRET.trim()
    : undefined;
}

export function purchaseConsent(cookie: string | undefined) {
  return parseConsent(cookie, tracking.consentVersion)?.purchaseGrant;
}

export const purchaseCookieName = (orderId: string) =>
  `ucb-purchase-${orderId}`;

function contextKey(secret: string) {
  return createHmac("sha256", secret)
    .update("caviar-berry ga4 purchase context v1")
    .digest();
}

export function sealPurchaseContext(
  secret: string,
  order: Order,
  grant: string,
  input: unknown,
) {
  if (
    !isRecord(input) ||
    input.grant !== grant ||
    order.lines.some((line) => isTestProduct({ id: line.productId }))
  )
    return undefined;
  const identifiers = purchaseIdentifiers(input.clientId, input.sessionId);
  if (!identifiers) return undefined;
  const context: PurchaseContext = {
    ...identifiers,
    grant,
    capturedAt: order.createdAt,
  };
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", contextKey(secret), iv);
  cipher.setAAD(Buffer.from(order.id));
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(context)),
    cipher.final(),
  ]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString(
    "base64url",
  );
}

export function openPurchaseContext(
  secret: string,
  orderId: string,
  grant: string,
  token: string,
  now: number,
) {
  if (!/^[A-Za-z0-9_-]{40,380}$/.test(token)) return null;
  try {
    const bytes = Buffer.from(token, "base64url");
    const decipher = createDecipheriv(
      "aes-256-gcm",
      contextKey(secret),
      bytes.subarray(0, 12),
    );
    decipher.setAAD(Buffer.from(orderId));
    decipher.setAuthTag(bytes.subarray(12, 28));
    const json = Buffer.concat([
      decipher.update(bytes.subarray(28)),
      decipher.final(),
    ]);
    const context = JSON.parse(json.toString("utf8")) as PurchaseContext;
    if (
      context.grant !== grant ||
      !Number.isSafeInteger(context.capturedAt) ||
      now < context.capturedAt ||
      now >= context.capturedAt + purchaseContextMaxAge * 1000
    )
      return null;
    return context;
  } catch {
    return null;
  }
}

export async function deliverPurchase(
  id: string,
  accessKey: string,
  context: PurchaseContext,
  secret: string,
  signal: AbortSignal,
) {
  const db = firebaseAdminDatabase();
  const ref = orderCollection(db).doc(id);
  const claim = ref.collection("analytics").doc("purchase");
  const purchase = await db.runTransaction(async (tx) => {
    const order = orderData(await tx.get(ref));
    if (signal.aborted) return "request_aborted" as const;
    if (!canAccessOrder(order, accessKey)) return "order_unavailable" as const;
    if (order.createdAt !== context.capturedAt)
      return "context_invalid" as const;
    if (order.payment.status !== "paid")
      return "payment_not_confirmed" as const;
    const { paidAt } = order.payment;
    const now = Date.now();
    if (
      !paidAt ||
      !Number.isSafeInteger(paidAt) ||
      paidAt < context.capturedAt ||
      paidAt > now
    )
      return "payment_timestamp_invalid" as const;
    if (
      now - paidAt >= 72 * hour ||
      now >= context.capturedAt + purchaseContextMaxAge * 1000
    )
      return "delivery_window_expired" as const;
    const params = purchaseEcommerce(order);
    if (!params) return "items_ineligible" as const;
    if ((await tx.get(claim)).exists) return "already_attempted" as const;
    const sessionStart = (context.sessionId ?? 0) * 1000;
    const sessionMatches =
      sessionStart > 0 &&
      sessionStart <= paidAt &&
      now - sessionStart < 24 * hour &&
      paidAt - sessionStart < hour / 2;
    tx.create(claim, { attemptedAt: now });
    return {
      client_id: context.clientId,
      timestamp_micros: paidAt * 1000,
      consent: { ad_user_data: "DENIED", ad_personalization: "DENIED" },
      events: [
        {
          name: "purchase",
          params: {
            ...params,
            ...(sessionMatches && { session_id: context.sessionId }),
          },
        },
      ],
    };
  });
  if (typeof purchase === "string")
    return logPurchaseSkip("delivery", purchase);
  if (signal.aborted) return logPurchaseSkip("delivery", "request_aborted");
  const url = new URL("https://www.google-analytics.com/mp/collect");
  url.searchParams.set("measurement_id", tracking.google.measurementId);
  url.searchParams.set("api_secret", secret);
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(purchase),
    signal: AbortSignal.any([signal, AbortSignal.timeout(2500)]),
    redirect: "error",
    cache: "no-store",
  });
  if (!response.ok) console.warn("GA4 purchase rejected", response.status);
}
