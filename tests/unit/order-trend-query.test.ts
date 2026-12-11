import assert from "node:assert/strict";
import test from "node:test";
import {
  orderTrendWindow,
  type OrderTrendPeriod,
} from "../../src/domain/order-metrics.ts";
import type { readOrderTrend } from "../../src/lib/server/dashboard-metrics.ts";
import { serverModule } from "../helpers/server-module.ts";

type Row = { createdAt: number; status?: string };

function trendFixture(rows: Row[], afterPreflight?: () => void) {
  const countLimits: number[] = [];
  const reads = { counts: 0, documents: 0, projectedQueries: 0 };
  function query(
    matches: (row: Row) => boolean = () => true,
    take = Number.POSITIVE_INFINITY,
  ) {
    const selected = () => rows.filter(matches).slice(0, take);
    return {
      where(field: keyof Row, operator: string, expected: number | string) {
        return query((row) => {
          if (!matches(row)) return false;
          const actual = row[field];
          if (operator === "==") return actual === expected;
          if (typeof actual !== "number" || typeof expected !== "number")
            return false;
          assert.ok(operator === ">=" || operator === "<");
          return operator === ">=" ? actual >= expected : actual < expected;
        }, take);
      },
      orderBy(field: string, direction: string) {
        assert.deepEqual([field, direction], ["createdAt", "desc"]);
        return query(matches, take);
      },
      count: () => ({
        async get() {
          reads.counts++;
          const count = selected().length;
          countLimits.push(take);
          if (reads.counts === 1) afterPreflight?.();
          return { data: () => ({ count }) };
        },
      }),
      select(...fields: string[]) {
        assert.deepEqual(fields, ["createdAt", "status"]);
        return query(matches, take);
      },
      limit: (limit: number) => query(matches, limit),
      async get() {
        ++reads.projectedQueries;
        const docs = selected().map((row) => ({
          get: (field: keyof Row) => row[field],
        }));
        reads.documents += docs.length;
        return { size: docs.length, docs };
      },
    };
  }
  const { readOrderTrend: read } = serverModule<{
    readOrderTrend: typeof readOrderTrend;
  }>("src/lib/server/dashboard-metrics.ts", {
    "next/cache": { unstable_cache: (compute: unknown) => compute },
    "./orders/storage": { orderCollection: () => query() },
    "./firestore": {},
  });
  return { read, reads, countLimits };
}

test("sparse trends project only their order status and date across calendar boundaries", async () => {
  const now = Date.now();
  for (const period of [
    "week",
    "month",
    "sixty",
  ] as const satisfies readonly OrderTrendPeriod[]) {
    const window = orderTrendWindow(period, now);
    const { read, reads, countLimits } = trendFixture([
      { createdAt: window.from - 1, status: "received" },
      { createdAt: window.from, status: "received" },
      { createdAt: window.buckets[0]!.to - 1, status: "dispute" },
      { createdAt: window.buckets[1]!.from, status: "cancelled" },
      { createdAt: window.buckets[1]!.from, status: "new" },
      { createdAt: window.buckets[1]!.from, status: "legacy" },
      { createdAt: window.buckets[1]!.from },
      { createdAt: window.to, status: "received" },
    ]);
    const report = await read(period);
    assert.deepEqual(
      report?.buckets.slice(0, 2).map((bucket) => bucket.counts),
      [
        { done: 1, open: 0, new: 0, problem: 1 },
        { done: 0, open: 2, new: 1, problem: 1 },
      ],
    );
    assert.deepEqual(reads, { counts: 1, documents: 6, projectedQueries: 1 });
    assert.deepEqual(countLimits, [window.buckets.length * 5 - 1]);
  }
});

test("empty trends use one count and dense trends retain complete aggregated buckets", async () => {
  const empty = trendFixture([]);
  assert.equal((await empty.read("week"))?.buckets.length, 7);
  assert.deepEqual(empty.reads, {
    counts: 1,
    documents: 0,
    projectedQueries: 0,
  });

  const week = orderTrendWindow("week");
  const dense = trendFixture(
    Array.from({ length: 34 }, (_, index) => ({
      createdAt: week.from + index,
      status: ["received", "new", "dispute", "cancelled", "legacy"][index % 5],
    })),
  );
  assert.deepEqual((await dense.read("week"))?.buckets[0]?.counts, {
    done: 7,
    open: 6,
    new: 7,
    problem: 14,
  });
  assert.deepEqual(dense.reads, {
    counts: 36,
    documents: 0,
    projectedQueries: 0,
  });
});

test("orders added after the preflight cannot produce a truncated trend", async () => {
  const week = orderTrendWindow("week");
  const rows: Row[] = [{ createdAt: week.from, status: "received" }];
  const fixture = trendFixture(rows, () => {
    rows.push(
      ...Array.from({ length: 34 }, () => ({
        createdAt: week.from,
        status: "new",
      })),
    );
  });
  assert.deepEqual((await fixture.read("week"))?.buckets[0]?.counts, {
    done: 1,
    open: 0,
    new: 34,
    problem: 0,
  });
  assert.deepEqual(fixture.reads, {
    counts: 36,
    documents: 34,
    projectedQueries: 1,
  });
});
