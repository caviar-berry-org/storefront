"use server";
import type { compareSales } from "@/domain/sales-comparison";
import { getStaffSession } from "@/lib/server/staff-session";
import { readPaymentReport } from "@/lib/server/payment-report";
import { reportQuery } from "@/lib/server/reports/query";
import { catalogStaff } from "@/lib/server/catalog/access";
import { kyivDate } from "@/domain/inquiry";
import { closedCalendarWindow } from "@/domain/payment-report";
import { readCampaign } from "@/lib/server/reports/campaign";
import { readDemand } from "@/lib/server/reports/demand";
import { readStock } from "@/lib/server/reports/catalog";

export async function loadSales() {
  return reportQuery<ReturnType<typeof compareSales>>(
    getStaffSession,
    async () => {
      const r = await readPaymentReport();
      if (r.error) return { error: r.error };
      return { data: r.sales, at: r.at };
    },
  );
}
export async function loadCampaign() {
  return reportQuery(catalogStaff, () => readCampaign(kyivDate()));
}
export async function loadQueue() {
  return reportQuery(catalogStaff, () => readDemand(kyivDate(), false));
}
export async function loadRequests() {
  return reportQuery(catalogStaff, () => readDemand(kyivDate(), true));
}
export async function loadSpeed() {
  return reportQuery(catalogStaff, async () => {
    const now = Date.now();
    const window = closedCalendarWindow(30, now);
    const [paid, stock] = await Promise.all([
      readPaymentReport(window),
      readStock(),
    ]);
    if (paid.error) return { error: paid.error };
    if (!paid.moves) return { error: "incomplete" };
    if ("error" in stock) return stock;
    return {
      data: {
        packs: stock.data,
        moves: paid.moves,
        days: window.days.map((d) => d.firstDay),
        today: kyivDate(new Date(now)),
        paidAt: paid.at,
      },
      at: stock.at,
    };
  });
}
