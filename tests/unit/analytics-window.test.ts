import assert from "node:assert/strict";
import test from "node:test";
import {
  analyticsWindow,
  channelShares,
  isAnalyticsPeriod,
  kyivDay,
  kyivDayStart,
  kyivOffsetMinutes,
} from "../../src/domain/analytics-window.ts";
import { channelChartModel } from "../../src/domain/channel-chart.ts";

test("Kyiv day boundaries follow the zone's own clock, summer and winter", () => {
  // Winter: UTC+2. Summer: UTC+3.
  assert.equal(kyivOffsetMinutes(Date.UTC(2026, 0, 15, 12)), 120);
  assert.equal(kyivOffsetMinutes(Date.UTC(2026, 6, 15, 12)), 180);
  // Midnight in Kyiv is 22:00 UTC the day before in winter, 21:00 in summer.
  assert.equal(kyivDayStart("2026-01-15"), Date.UTC(2026, 0, 14, 22));
  assert.equal(kyivDayStart("2026-07-15"), Date.UTC(2026, 6, 14, 21));
  // The boundary belongs to the day it opens, not the one before it.
  assert.equal(kyivDay(kyivDayStart("2026-07-15")), "2026-07-15");
  assert.equal(kyivDay(kyivDayStart("2026-07-15") - 1), "2026-07-14");
});

test("a window covers whole Kyiv days ending today, and says which ones", () => {
  // 14 November 2026, 10:10 Kyiv.
  const now = Date.UTC(2026, 10, 14, 8, 10);
  const week = analyticsWindow("week", now);
  assert.equal(week.days, 7);
  assert.equal(week.firstDay, "2026-11-08");
  assert.equal(week.lastDay, "2026-11-14");
  // Seven days inclusive, so the bounds are exactly seven midnights apart.
  assert.equal((week.to - week.from) / 86400000, 7);
  // Today's orders are inside the window; tomorrow's are not.
  assert.ok(now >= week.from && now < week.to);
  assert.equal(analyticsWindow("month", now).firstDay, "2026-10-16");
  assert.equal(analyticsWindow("year", now).firstDay, "2025-11-15");
  // The window must not move between two reads inside the same Kyiv day.
  assert.deepEqual(
    analyticsWindow("week", Date.UTC(2026, 10, 14, 21, 59)),
    week,
  );
});

test("only the three known periods are accepted", () => {
  assert.ok(isAnalyticsPeriod("week"));
  assert.ok(!isAnalyticsPeriod("decade"));
  assert.ok(!isAnalyticsPeriod(undefined));
});

test("channel shares drop empty channels, rank by orders and never invent a total", () => {
  const { rows, orders, revenue } = channelShares([
    { source: "google", count: 2, total: 40000 },
    { source: "instagram", count: 5, total: 90000 },
    { source: "tiktok", count: 0, total: 0 },
    { source: "telegram", count: 2, total: 60000 },
  ]);
  assert.deepEqual(
    rows.map((row) => row.source),
    // Equal counts fall back to revenue, so the ranking is never arbitrary.
    ["instagram", "telegram", "google"],
  );
  assert.equal(orders, 9);
  assert.equal(revenue, 190000);
  assert.equal(rows[0]!.share, 55.6);
  // Independent rounding may not reach exactly 100; forcing it would show a
  // channel a number it did not earn.
  assert.ok(
    Math.abs(rows.reduce((sum, row) => sum + row.share, 0) - 100) < 0.2,
  );
  assert.deepEqual(channelShares([]), { rows: [], orders: 0, revenue: 0 });
});

test("channel columns preserve the scale and fill the available plot", () => {
  const { rows } = channelShares([
    { source: "instagram", count: 9, total: 2460000 },
    { source: "google", count: 3, total: 1310000 },
  ]);
  const narrow = channelChartModel(rows, 288);
  const wide = channelChartModel(rows, 1080);
  const [lead, second] = wide.columns;
  assert.ok(Math.abs(lead!.height / second!.height - 3) < 0.0001);
  assert.equal(lead!.intensity, 1);
  assert.equal(second!.intensity, 1 / 3);
  assert.equal(wide.width, 1080);
  assert.equal(narrow.width, 288);
  assert.equal(narrow.height, wide.height);
  assert.equal(wide.ticks.at(-1)!.value, 10);
  for (const column of wide.columns) {
    assert.equal(column.y + column.height, wide.plot.bottom);
    assert.ok(column.x >= wide.plot.left);
    assert.ok(column.x + column.width <= wide.plot.right);
  }
  assert.ok(lead!.center < wide.width / 2 && second!.center > wide.width / 2);
  assert.equal(
    (lead!.center + second!.center) / 2,
    (wide.plot.left + wide.plot.right) / 2,
  );
});

test("channel chart scales color intensity by metric and preserves equal values", () => {
  const rows = channelShares([
    { source: "instagram", count: 1, total: 1999 },
    { source: "google", count: 1, total: 0 },
  ]).rows;
  const ordered = channelChartModel(rows, 500);
  assert.deepEqual(
    ordered.columns.map(({ intensity }) => intensity),
    [1, 1],
  );
  const paid = channelChartModel(rows, 500, "paid");
  assert.deepEqual(
    paid.columns.map(({ intensity }) => intensity),
    [1, 0],
  );
  assert.equal(paid.columns[1]!.height, 0);
  assert.ok(paid.columns[0]!.y > paid.ticks.at(-1)!.y);
  const zero = channelChartModel(
    rows.map((row) => ({ ...row, total: 0 })),
    500,
    "paid",
  );
  assert.ok(zero.empty);
  assert.ok(
    zero.columns.every(
      ({ height, intensity }) => height === 0 && intensity === 0,
    ),
  );
});

test("fifteen sources get room to scroll at phone widths", () => {
  const many = channelShares(
    Array.from({ length: 15 }, (_, index) => ({
      source: "s" + index,
      count: 15 - index,
      total: 1000,
    })),
  );
  const model = channelChartModel(many.rows, 288);
  assert.ok(model.width > 288);
  assert.ok(model.pitch >= 92);
  assert.ok(model.columns.at(-1)!.center < model.plot.right);
});
