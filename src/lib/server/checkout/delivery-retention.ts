import "server-only";
import { firebaseAdminDatabase } from "../firestore";
import { logCommerce } from "../observability";
import { incidentCollection, incidentGroups } from "./delivery-incident";

const batchSize = 100;

export async function purgeExpiredDeliveryIncidents(now = Date.now()) {
  const db = firebaseAdminDatabase();
  const expiredBefore = new Date(now);
  await Promise.all(
    [incidentCollection, incidentGroups].map(async (collection) => {
      try {
        const count = await db.runTransaction(async (tx) => {
          const expired = await tx.get(
            db
              .collection(collection)
              .where("expiresAt", "<=", expiredBefore)
              .select()
              .limit(batchSize),
          );
          for (const doc of expired.docs) tx.delete(doc.ref);
          return expired.docs.length;
        });
        if (count === batchSize)
          logCommerce("warn", "checkout.followup_unavailable", {
            reason: "retention_batch_full",
            collection,
          });
      } catch {
        logCommerce("error", "checkout.followup_unavailable", {
          reason: "retention_cleanup_failed",
          collection,
        });
      }
    }),
  );
}
