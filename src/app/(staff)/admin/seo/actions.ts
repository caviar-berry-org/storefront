"use server";

import { isAnalyticsPeriod } from "@/domain/analytics-window";
import { readChannelMetrics } from "@/lib/server/dashboard-metrics";
import { getStaffSession } from "@/lib/server/staff-session";

export type ChannelReportData = Extract<
  NonNullable<Awaited<ReturnType<typeof readChannelMetrics>>>,
  { indexRequired: false }
>;

export type ChannelReportResult =
  | ChannelReportData
  | { error: "session" | "invalid" | "index" | "unavailable" };

export async function queryChannelReport(
  period: unknown,
): Promise<ChannelReportResult> {
  if (!(await getStaffSession())) return { error: "session" };
  if (!isAnalyticsPeriod(period)) return { error: "invalid" };
  const data = await readChannelMetrics(period);
  if (!data) return { error: "unavailable" };
  if (data.indexRequired) return { error: "index" };
  return data;
}
