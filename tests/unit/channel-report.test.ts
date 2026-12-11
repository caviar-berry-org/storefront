import assert from "node:assert/strict";
import test from "node:test";
import type { ChannelReportResult } from "../../src/app/(staff)/admin/seo/actions.ts";
import { analyticsWindow } from "../../src/domain/analytics-window.ts";
import { serverModule } from "../helpers/server-module.ts";

test("the UTM report requires a staff session and a known period before reading aggregates", async () => {
  const window = analyticsWindow("month");
  const data = {
    window,
    period: "month",
    rows: [],
    orders: 0,
    revenue: 0,
    at: Date.now(),
    indexRequired: false,
  };
  let allowed = false;
  let next = { ...data };
  const calls: unknown[] = [];
  const { queryChannelReport } = serverModule<{
    queryChannelReport(period: unknown): Promise<ChannelReportResult>;
  }>("src/app/(staff)/admin/seo/actions.ts", {
    "@/lib/server/staff-session": {
      getStaffSession: async () => (allowed ? { role: "manager" } : null),
    },
    "@/lib/server/dashboard-metrics": {
      readChannelMetrics: async (period: unknown) => {
        calls.push(period);
        return next;
      },
    },
  });

  assert.deepEqual(await queryChannelReport("month"), { error: "session" });
  allowed = true;
  assert.deepEqual(await queryChannelReport(["month"]), { error: "invalid" });
  assert.deepEqual(calls, []);
  assert.deepEqual(await queryChannelReport("month"), data);
  assert.deepEqual(calls, ["month"]);
  next = { ...data, indexRequired: true };
  assert.deepEqual(await queryChannelReport("month"), { error: "index" });
});
