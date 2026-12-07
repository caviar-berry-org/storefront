import { monoInvoiceLifetimeMs } from "@/domain/unpaid-orders";
import {
  announceUnpaidOrders,
  reconcilePendingInvoices,
} from "@/lib/server/checkout/unpaid";
import { cronAuthorized } from "@/lib/server/cron-auth";
import { errorLabel, logCommerce } from "@/lib/server/observability";
import { deliverOrderNotifications } from "@/lib/server/orders/notifications";
export const maxDuration = 60;

// mono never reports expiry: without this a dead invoice holds stock till morning.
export async function GET(request: Request) {
  if (!cronAuthorized(request)) return new Response(null, { status: 401 });
  try {
    const now = Date.now();
    const { checked, unavailable, paid } = await reconcilePendingInvoices({
      olderThanMs: monoInvoiceLifetimeMs,
      now,
      // A stuck invoice is reported once a day, by the nightly reconcile.
      alert: false,
    });
    await Promise.allSettled(paid.map((id) => deliverOrderNotifications(id)));
    const announced = await announceUnpaidOrders(now);
    return Response.json(
      { checked, unavailable, announced },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    logCommerce("error", "reconcile.unavailable", {
      scope: "payments",
      cause: errorLabel(error),
    });
    return Response.json(
      { code: "RECONCILIATION_UNAVAILABLE" },
      { status: 503 },
    );
  }
}
