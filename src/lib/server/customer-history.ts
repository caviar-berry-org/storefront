import "server-only";
import type { CustomerActivity } from "@/domain/customer-directory";
import { isOrderId, isOrderStatus } from "@/domain/orders";
import { isInquiryId, restockProductLabel } from "@/domain/staff-inquiries";
import { products } from "@/lib/catalog";
import { initialGifts } from "@/lib/catalog-fixtures";
import { orderCollection } from "./orders/storage";
import { errorLabel } from "./observability";

function legacyLabel(
  doc: FirebaseFirestore.DocumentSnapshot,
  subject: string | null,
) {
  const target = doc.get("targetId");
  if (typeof target !== "string") return;
  if (target.startsWith("promo-sets/")) return subject ?? undefined;
  if (target.startsWith("gifts/"))
    return initialGifts().find((gift) => gift.id === target.slice(6))?.data.name
      .ua;
  const product = products.find((item) => item.id === target);
  if (product) return restockProductLabel(product, doc.get("variantId"));
}

export async function resolveCustomerHistory(
  db: FirebaseFirestore.Firestore,
  customerId: string,
  activity: CustomerActivity[],
) {
  const refs = activity.map((event) => {
    if (event.kind === "order" && isOrderId(event.orderId))
      return orderCollection(db).doc(event.orderId);
    if (
      event.kind === "restock" &&
      !event.restockLabel &&
      isInquiryId(event.id)
    )
      return db.collection("inquiries").doc(event.id);
  });
  const unique = new Map<string, FirebaseFirestore.DocumentReference>();
  for (const ref of refs) if (ref) unique.set(ref.path, ref);
  if (!unique.size) return { activity, historyUnavailable: false };
  try {
    const snapshots = await db.getAll(...unique.values(), {
      fieldMask: [
        "customer.id",
        "status",
        "kind",
        "customerId",
        "targetId",
        "variantId",
      ],
    });
    const byPath = new Map(snapshots.map((doc) => [doc.ref.path, doc]));
    const rows = activity.map((event, i) => {
      const ref = refs[i];
      const doc = ref && byPath.get(ref.path);
      if (!doc?.exists) return event;
      if (event.kind === "order" && doc.get("customer.id") === customerId) {
        const status = doc.get("status");
        if (isOrderStatus(status)) return { ...event, orderStatus: status };
      }
      if (
        event.kind === "restock" &&
        doc.get("kind") === "notify" &&
        doc.get("customerId") === customerId
      )
        return { ...event, restockLabel: legacyLabel(doc, event.subject) };
      return event;
    });
    return { activity: rows, historyUnavailable: false };
  } catch (error) {
    console.error("[staff.customer.history]", { cause: errorLabel(error) });
    return { activity, historyUnavailable: true };
  }
}
