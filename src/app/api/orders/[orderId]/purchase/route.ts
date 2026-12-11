import { cookies } from "next/headers";
import { tracking } from "@/content/tracking";
import { consentCookie } from "@/domain/consent";
import { sameOrigin } from "@/lib/server/form-request";
import { clientAddress, spendRequest } from "@/lib/server/rate-limit";
import {
  deliverPurchase,
  logPurchaseSkip,
  openPurchaseContext,
  purchaseAnalyticsSecret,
  purchaseConsent,
  purchaseCookieName,
} from "@/lib/server/purchase-analytics";

export async function POST(
  request: Request,
  context: { params: Promise<{ orderId: string }> },
) {
  const done = () =>
    new Response(null, {
      status: 204,
      headers: { "Cache-Control": "no-store" },
    });
  if (request.headers.get("origin") !== tracking.google.origin) return done();
  const { orderId } = await context.params;
  if (!/^[a-f\d]{40}$/.test(orderId)) return done();
  const skip = (reason: Parameters<typeof logPurchaseSkip>[1]) => {
    logPurchaseSkip("receipt", reason);
    return done();
  };
  if (!sameOrigin(request)) return skip("origin_mismatch");
  const secret = purchaseAnalyticsSecret();
  if (!secret) return skip("disabled");
  if (request.signal.aborted) return skip("request_aborted");
  if (
    spendRequest(`purchase:${clientAddress(request)}`, {
      limit: 30,
      windowMs: 60_000,
    })
  )
    return skip("rate_limited");
  try {
    const jar = await cookies();
    const grant = purchaseConsent(jar.get(consentCookie)?.value);
    const token = jar.get(purchaseCookieName(orderId))?.value;
    const key = jar.get(`ucb-order-${orderId}`)?.value;
    if (!grant) return skip("grant_missing");
    if (!key || key.length > 100) return skip("order_unavailable");
    if (!token) return skip("context_missing");
    const purchase = openPurchaseContext(
      secret,
      orderId,
      grant,
      token,
      Date.now(),
    );
    if (!purchase) return skip("context_invalid");
    await deliverPurchase(orderId, key, purchase, secret, request.signal);
  } catch {
    return skip("processing_failed");
  }
  return done();
}
