"use server";

import { readPaymentReport } from "@/lib/server/payment-report";
import { getStaffSession } from "@/lib/server/staff-session";

export async function loadDashboardPayments() {
  if (!(await getStaffSession())) return { error: "session" } as const;
  return readPaymentReport();
}

export type DashboardPaymentResult = Awaited<
  ReturnType<typeof loadDashboardPayments>
>;
export type DashboardPaymentData = Extract<
  DashboardPaymentResult,
  { periods: unknown }
>;
