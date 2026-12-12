import "server-only";
import { createHash } from "node:crypto";

import { orderCollectionPath, type Order } from "@/domain/orders";
import { firebaseAdminDatabase } from "../firestore";

export function checkoutOrderId(key: string) {
  return createHash("sha256")
    .update("checkout:" + key)
    .digest("hex")
    .slice(0, 40);
}

export function orderCollection(db = firebaseAdminDatabase()) {
  return db.collection(orderCollectionPath(process.env.APP_ENV));
}

export function orderData(doc: FirebaseFirestore.DocumentSnapshot) {
  if (!doc.exists) return null;
  return { ...(doc.data() as Omit<Order, "id">), id: doc.id };
}
