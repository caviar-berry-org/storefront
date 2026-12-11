import "server-only";

import { AggregateField } from "firebase-admin/firestore";
import { unstable_cache } from "next/cache";
import { catalogCollections } from "@/lib/catalog-collections";
import { kyivDate } from "@/domain/inquiry";
import {
  inventoryExpiryWindowEnd,
  isLowInventory,
} from "@/domain/inventory-alerts";
import type { CaviarData } from "@/domain/managed-catalog";
import { firebaseAdminDatabase } from "./firestore";
import { orderCollection } from "./orders/storage";
import { utmSources } from "@/domain/attribution";
import {
  countedGroupStatuses,
  groupOrderCounts,
  summarizeOrderTrend,
  orderTrendWindow,
  orderTrendWindowFrom,
  type OrderTrendBucket,
  type OrderTrendPeriod,
  type OrderTrendWindow,
} from "@/domain/order-metrics";
import {
  analyticsWindow,
  channelShares,
  type AnalyticsPeriod,
} from "@/domain/analytics-window";
import { errorLabel, indexRequired } from "./observability";

/**
 * Five minutes, not one.
 *
 * This cache is shared by every staff member and every tab, and it refreshes
 * only when someone actually opens the page — so the window is what decides
 * how often Firestore is touched at all. A dashboard figure five minutes old
 * costs nothing in practice: the authoritative records are the order list and
 * the inventory pages, which are never read through here. The panels print
 * the moment of the snapshot, so the number is always labelled with its age.
 */
const revalidate = 300;

const completedOrders = unstable_cache(
  async () => {
    const result = await orderCollection()
      .where("status", "==", "received")
      .aggregate({
        count: AggregateField.count(),
        total: AggregateField.sum("totalMinor"),
      })
      .get();
    return { ...result.data(), at: Date.now() };
  },
  [
    "staff-dashboard-completed-v1",
    process.env.APP_ENV ?? "",
    process.env.FIREBASE_PROJECT_ID ?? "",
  ],
  { revalidate },
);

const completedDiscounts = unstable_cache(
  async () => {
    const result = await orderCollection()
      .where("status", "==", "received")
      .aggregate({ discount: AggregateField.sum("discountMinor") })
      .get();
    return { ...result.data(), at: Date.now() };
  },
  [
    "staff-dashboard-discounts-v2",
    process.env.APP_ENV ?? "",
    process.env.FIREBASE_PROJECT_ID ?? "",
  ],
  { revalidate },
);

const inventoryAlerts = unstable_cache(
  async (today: string) => {
    const warningDate = inventoryExpiryWindowEnd(today);
    const snapshot = await firebaseAdminDatabase()
      .collection(catalogCollections.caviar.records)
      .select("data.stock", "data.copy.ua.variants")
      .get();
    let expiring = 0;
    let low = 0;
    for (const doc of snapshot.docs) {
      const { copy, stock } = doc.get("data") as CaviarData;
      for (const variant of copy.ua.variants) {
        const pack = stock[variant.id];
        if (!pack) continue;
        if (isLowInventory(pack, variant.available)) low++;
        if (
          pack.batches.some(
            ({ expiresOn }) => expiresOn >= today && expiresOn < warningDate,
          )
        )
          expiring++;
      }
    }
    // Batches already past their date are not a dashboard figure: they need
    // the batch, the pack and the product beside them, which is what the
    // inventory table shows. Counting them here only said "go and look".
    return { expiring, low, at: Date.now() };
  },
  [
    "staff-dashboard-inventory-v2",
    process.env.APP_ENV ?? "",
    process.env.FIREBASE_PROJECT_ID ?? "",
  ],
  { revalidate },
);

async function withDeadline<T>(request: Promise<T>, ms = 5000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      request,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () =>
            reject(
              Object.assign(new Error("Dashboard query timed out"), {
                code: 4,
              }),
            ),
          ms,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Aggregations run in rounds rather than all at once. A sixty-day window asks
 * for 150 of them, and firing every one onto the gRPC channel together queues
 * them anyway while making a single slow reply look like a total outage.
 */
async function inRounds<T>(jobs: readonly (() => Promise<T>)[], size: number) {
  const results: T[] = [];
  for (let start = 0; start < jobs.length; start += size)
    results.push(
      ...(await Promise.all(
        jobs.slice(start, start + size).map((job) => job()),
      )),
    );
  return results;
}

/**
 * Orders and received money per acquisition channel over one reporting window.
 *
 * One count-and-sum aggregation per source rather than a scan: an aggregation
 * bills a fraction of the documents it covers, so the cost stays flat as the
 * order book grows, while reading the documents would not. Only the window the
 * staff member is looking at is queried, and the result is cached per window.
 */
const channelOrders = unstable_cache(
  async (period: AnalyticsPeriod, from: number, to: number) => {
    // One source failing must not blank the whole panel.
    const results = await Promise.allSettled(
      utmSources.map(async (source) => {
        const window = orderCollection()
          .where("attribution.source", "==", source)
          .where("createdAt", ">=", from)
          .where("createdAt", "<", to);
        // Counted: every tagged order. Credited: only payments that arrived.
        const [placed, received] = await Promise.all([
          window.aggregate({ count: AggregateField.count() }).get(),
          window
            .where("payment.status", "==", "paid")
            .aggregate({ total: AggregateField.sum("totalMinor") })
            .get(),
        ]);
        return {
          source,
          count: placed.data().count,
          total: received.data().total,
        };
      }),
    );
    const failure = results.find((result) => result.status === "rejected");
    // Every failure leaves the cache empty, the missing index included: a
    // rejected promise is not stored, so the next request asks Firestore again
    // instead of replaying the failure for the rest of the cache window.
    if (failure) throw failure.reason;
    return {
      period,
      ...channelShares(
        results.flatMap((result) =>
          result.status === "fulfilled" ? [result.value] : [],
        ),
      ),
      indexRequired: false as const,
      at: Date.now(),
    };
  },
  [
    // v3: the money column counts received payments, not placed orders.
    "staff-dashboard-channels-v3",
    process.env.APP_ENV ?? "",
    process.env.FIREBASE_PROJECT_ID ?? "",
  ],
  { revalidate },
);

export type ChannelMetrics = Awaited<ReturnType<typeof channelOrders>>;

export async function readChannelMetrics(period: AnalyticsPeriod) {
  const window = analyticsWindow(period);
  try {
    // The window is part of the cache key, so a cached answer always describes
    // the days its label names, even as the day rolls over in Kyiv.
    const metrics = await withDeadline(
      channelOrders(period, window.from, window.to),
    );
    return { ...metrics, window };
  } catch (error) {
    // The composite index is deployed separately from the app, so an admin
    // opening this before `firebase deploy --only firestore:indexes` must be
    // told that, not shown a generic outage. Answered outside the cached query
    // on purpose: the banner then disappears on the first request after the
    // index is ready, rather than outliving it by a whole cache window.
    if (indexRequired(error)) {
      // Logged as well, because the message names the index Firestore wants —
      // the one fact that turns this banner into a one-line fix.
      console.warn("[staff.dashboard]", {
        query: "channels",
        period,
        indexRequired: true,
        message:
          error instanceof Error ? error.message.slice(0, 300) : undefined,
      });
      return {
        period,
        rows: [],
        orders: 0,
        revenue: 0,
        indexRequired: true as const,
        at: Date.now(),
        window,
      };
    }
    // Name the error. A log that prints an empty object is the same as no log.
    console.error("[staff.dashboard]", {
      query: "channels",
      period,
      cause: errorLabel(error),
      message: error instanceof Error ? error.message.slice(0, 300) : undefined,
    });
    return null;
  }
}

export async function readDashboardMetrics(includeInventory: boolean) {
  const results = await Promise.allSettled([
    withDeadline(completedOrders()),
    withDeadline(completedDiscounts()),
    includeInventory
      ? withDeadline(inventoryAlerts(kyivDate()))
      : Promise.resolve(null),
  ]);
  for (const [index, result] of results.entries()) {
    if (result.status === "fulfilled") continue;
    const error: unknown = result.reason;
    const code =
      error instanceof Error &&
      "code" in error &&
      typeof error.code === "number"
        ? error.code
        : undefined;
    console.error("[staff.dashboard]", {
      query: ["orders", "discounts", "inventory"][index],
      code,
    });
  }
  const [orders, discounts, inventory] = results;
  const dates = results.flatMap((result) =>
    result.status === "fulfilled" && result.value ? [result.value.at] : [],
  );
  return {
    orders: orders.status === "fulfilled" ? orders.value : null,
    discounts: discounts.status === "fulfilled" ? discounts.value : null,
    inventory: inventory.status === "fulfilled" ? inventory.value : null,
    at: dates.length ? Math.min(...dates) : null,
  };
}

const trendRound = 30;
const countedTrendStatuses = [
  ...countedGroupStatuses.new,
  ...countedGroupStatuses.done,
  ...countedGroupStatuses.problem,
];

function ordersInRange(
  orders: FirebaseFirestore.Query,
  range: { from: number; to: number },
) {
  return orders
    .where("createdAt", ">=", range.from)
    .where("createdAt", "<", range.to);
}

async function aggregateTrendBuckets(
  orders: FirebaseFirestore.Query,
  window: OrderTrendWindow,
): Promise<OrderTrendBucket[]> {
  const jobs = window.buckets.map((range) => {
    const scoped = ordersInRange(orders, range);
    return [
      () => scoped.count().get(),
      ...countedTrendStatuses.map(
        (status) => () =>
          scoped
            .where("status", "==", status)
            .orderBy("createdAt", "desc")
            .count()
            .get(),
      ),
    ];
  });
  const counts = await inRounds(jobs.flat(), trendRound);
  const stride = countedTrendStatuses.length + 1;
  return window.buckets.map((range, index) => {
    const offset = index * stride;
    const [total, fresh, received, dispute, cancelled] = counts.slice(
      offset,
      offset + stride,
    );
    return {
      ...range,
      counts: groupOrderCounts(total!.data().count, {
        new: fresh!.data().count,
        received: received!.data().count,
        cancelled: cancelled!.data().count,
        dispute: dispute!.data().count,
      }),
    };
  });
}

async function trendBuckets(window: OrderTrendWindow) {
  const orders = orderCollection();
  const range = ordersInRange(orders, window);
  // The preflight plus the projected reads stay within the minimum cost of bucket counts.
  const projectionLimit =
    window.buckets.length * (countedTrendStatuses.length + 1) - 1;
  const { count } = (await range.limit(projectionLimit).count().get()).data();
  if (count === 0) return summarizeOrderTrend(window, []);
  if (count < projectionLimit) {
    const snapshot = await range
      .select("createdAt", "status")
      .limit(projectionLimit)
      .get();
    if (snapshot.size < projectionLimit) {
      return summarizeOrderTrend(
        window,
        snapshot.docs.map((doc) => ({
          createdAt: doc.get("createdAt"),
          status: doc.get("status"),
        })),
      );
    }
  }

  return aggregateTrendBuckets(orders, window);
}

const orderTrend = unstable_cache(
  async (period: OrderTrendPeriod, firstDay: string) => {
    const window = orderTrendWindowFrom(period, firstDay);
    return { period, buckets: await trendBuckets(window), at: Date.now() };
  },
  [
    "staff-dashboard-order-trend-v2",
    process.env.APP_ENV ?? "",
    process.env.FIREBASE_PROJECT_ID ?? "",
  ],
  { revalidate },
);

export type OrderTrend = Awaited<ReturnType<typeof orderTrend>> & {
  window: ReturnType<typeof orderTrendWindow>;
};

export async function readOrderTrend(
  period: OrderTrendPeriod,
): Promise<OrderTrend | null> {
  const window = orderTrendWindow(period);
  try {
    // Large windows can still need several rounds of bucket counts.
    const trend = await withDeadline(
      orderTrend(period, window.firstDay),
      12000,
    );
    return { ...trend, window };
  } catch (error) {
    console.error("[staff.dashboard]", {
      query: "orderTrend",
      period,
      cause: errorLabel(error),
      message: error instanceof Error ? error.message.slice(0, 300) : undefined,
    });
    return null;
  }
}
