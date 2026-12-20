import "server-only";

import { unstable_cache } from "next/cache";
import {
  closedCalendarWindow,
  summarizePayments,
  type PaymentReportRow,
} from "@/domain/payment-report";
import { compareSales, paidSale, type Sale } from "@/domain/sales-comparison";
import { stockMovements } from "@/domain/stock-speed";
import { errorLabel, indexRequired } from "./observability";
import { orderCollection } from "./orders/storage";

const maxRows = 500;

const readWindow = unstable_cache(
  async (window: ReturnType<typeof closedCalendarWindow>) => {
    const snapshot = await orderCollection()
      .where("payment.paidAt", ">=", window.from)
      .where("payment.paidAt", "<", window.to)
      .orderBy("payment.paidAt")
      .limit(maxRows + 1)
      .select(
        "payment.paidAt",
        "payment.status",
        "status",
        "inventoryState",
        "inventoryLines",
        "totalMinor",
        "attribution.source",
        "demo",
        "lines",
        "delivery.region",
        "delivery.cityRef",
      )
      .get();
    if (snapshot.size > maxRows) return { error: "limit" } as const;

    const rows = snapshot.docs.map(
      (doc) =>
        ({
          paidAt: doc.get("payment.paidAt"),
          status: doc.get("payment.status"),
          orderStatus: doc.get("status"),
          inventoryState: doc.get("inventoryState"),
          inventoryLines: doc.get("inventoryLines"),
          totalMinor: doc.get("totalMinor"),
          source: doc.get("attribution.source"),
          demo: doc.get("demo"),
          deliveryRegion: doc.get("delivery.region"),
          cityRef: doc.get("delivery.cityRef"),
          lines: doc.get("lines"),
        }) satisfies Sale & PaymentReportRow & { inventoryLines?: unknown },
    );
    const summary = summarizePayments(rows, window);
    if (summary.incomplete) return { error: "incomplete" } as const;
    const paid = rows.filter(paidSale);
    return {
      sales: compareSales(paid, window),
      moves: stockMovements(paid),
      deliveryRegions: summary.deliveryRegions,
      legacyCities: summary.legacyCities,
      periods: summary.periods,
      to: window.to,
      at: Date.now(),
    };
  },
  [
    "staff-payment-report-v4",
    process.env.APP_ENV ?? "",
    process.env.FIREBASE_PROJECT_ID ?? "",
  ],
  { revalidate: 3600 },
);

export async function readPaymentReport(window = closedCalendarWindow(30)) {
  try {
    return await readWindow(window);
  } catch (error) {
    console.error("[staff.dashboard.payments]", { cause: errorLabel(error) });
    return { error: indexRequired(error) ? "index" : "unavailable" } as const;
  }
}
