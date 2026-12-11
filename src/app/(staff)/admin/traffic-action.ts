"use server";
import { getStaffSession } from "@/lib/server/staff-session";
import { readTrafficReport } from "@/lib/server/traffic-report";

export async function loadTraffic(period: unknown) {
  if (!(await getStaffSession())) return { error: "session" } as const;
  if (period !== 7 && period !== 30) return { error: "invalid" } as const;
  return readTrafficReport(period);
}
export type TrafficResult = Awaited<ReturnType<typeof loadTraffic>>;
