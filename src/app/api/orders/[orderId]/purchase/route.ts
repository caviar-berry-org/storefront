import { cookies } from "next/headers";
import { tracking } from "@/content/tracking";
import { consentCookie } from "@/domain/consent";
import { sameOrigin } from "@/lib/server/form-request";
import { clientAddress, spendRequest } from "@/lib/server/rate-limit";
import {
  deliverPurchase,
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
  if (
    !sameOrigin(request) ||
    request.headers.get("origin") !== tracking.google.origin
  )
    return done();
  const secret = purchaseAnalyticsSecret();
  const { orderId } = await context.params;
  if (!secret || !/^[a-f\d]{40}$/.test(orderId) || request.signal.aborted)
    return done();
  if (
    spendRequest(`purchase:${clientAddress(request)}`, {
      limit: 30,
      windowMs: 60_000,
    })
  )
    return done();
  try {
    const jar = await cookies();
    const grant = purchaseConsent(jar.get(consentCookie)?.value);
    const token = jar.get(purchaseCookieName(orderId))?.value;
    const key = jar.get(`ucb-order-${orderId}`)?.value;
    if (!grant || !token || !key || key.length > 100) return done();
    const purchase = openPurchaseContext(
      secret,
      orderId,
      grant,
      token,
      Date.now(),
    );
    if (purchase)
      await deliverPurchase(orderId, key, purchase, secret, request.signal);
  } catch {
    console.warn("GA4 purchase unavailable");
  }
  return done();
}
