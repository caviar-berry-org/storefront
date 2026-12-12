import { queueRestockMail, deliverMailJobs } from "@/lib/server/mail/jobs";
import { reconcilePendingInvoices } from "@/lib/server/checkout/unpaid";
import { purgeExpiredDeliveryIncidents } from "@/lib/server/checkout/delivery-retention";
import { cronAuthorized } from "@/lib/server/cron-auth";
import { deliverCustomerNotifications } from "@/lib/server/orders/notifications";
import { firebaseAdminDatabase } from "@/lib/server/firestore";
import { errorLabel, logCommerce } from "@/lib/server/observability";
import { smtpTransport, type MailTransport } from "@/lib/server/mail/smtp";
import { sendScheduledDigests } from "@/lib/server/notify/digest";
export const maxDuration = 60;
export async function GET(request: Request) {
  if (!cronAuthorized(request)) return new Response(null, { status: 401 });
  const cleanup = purgeExpiredDeliveryIncidents().catch(() => {
    logCommerce("error", "checkout.followup_unavailable", {
      reason: "retention_cleanup_failed",
    });
  });
  let mailed = 0;
  try {
    const { checked, unavailable } = await reconcilePendingInvoices();
    // Retried by mail state, not by recency: a shipment letter queued for an
    // order placed weeks ago must still go out if the request-time attempt died.
    // "sending" is excluded on purpose — that outcome is ambiguous and must not
    // be resent automatically.
    const stalled = await firebaseAdminDatabase()
      .collectionGroup("notifications")
      .where("state", "in", ["pending", "failed"])
      .limit(40)
      .get();
    const orders = [
      ...new Set(
        stalled.docs
          .map((doc) => doc.ref.parent.parent?.id)
          .filter((id): id is string => Boolean(id)),
      ),
    ];
    mailed = orders.length;
    // One pooled connection for the whole batch, four orders at a time, and the
    // shared job queue drained once at the end rather than once per order.
    if (orders.length) {
      let shared: MailTransport | undefined;
      let unpoolable = false;
      try {
        for (let i = 0; i < orders.length; i += 4)
          await Promise.allSettled(
            orders.slice(i, i + 4).map((id) => {
              if (!shared && !unpoolable)
                try {
                  shared = smtpTransport(process.env, true);
                } catch {
                  // Fall back to one connection per letter, so a configuration
                  // fault is still classified by sendMail as it was before.
                  unpoolable = true;
                }
              return deliverCustomerNotifications(id, shared);
            }),
          );
      } finally {
        shared?.close();
      }
    }
    await queueRestockMail();
    await deliverMailJobs();
    // Last, and never allowed to fail the job: reconciliation moves money and
    // stock, a summary only describes it.
    await sendScheduledDigests().catch(() => {});
    return Response.json(
      { checked, unavailable, mailed },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    logCommerce("error", "reconcile.unavailable", {
      cause: errorLabel(error),
    });
    return Response.json(
      { code: "RECONCILIATION_UNAVAILABLE" },
      { status: 503 },
    );
  } finally {
    await cleanup;
  }
}
