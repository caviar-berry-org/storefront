"use server";
import { getStaffSession } from "@/lib/server/staff-session";
import { readGeoReport } from "@/lib/server/geo-report";

export async function loadGeoReport() {
  if (!(await getStaffSession())) return { error: "session" } as const;
  return { data: await readGeoReport() };
}
