import { resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { memoryFirestore } from "./firestore.ts";
import { serverModule } from "./server-module.ts";
import { initialCaviar } from "../../src/lib/catalog-fixtures.ts";
import { catalogCollections } from "../../src/lib/catalog-collections.ts";
import {
  christmasCampaign,
  christmasSets,
} from "../../src/content/christmas-sets.ts";
import { productView } from "../../src/domain/managed-catalog.ts";
import { cartLine, cartSummary } from "../../src/domain/cart.ts";
import { promoSetViews } from "../../src/domain/promo-sets.ts";
import { type MonoInvoice } from "../../src/domain/payment.ts";

import type { Order } from "../../src/domain/orders.ts";
import type { OrderInput } from "../../src/lib/server/checkout/create-order.ts";

export const jars = catalogCollections.caviar.records;
export const sets = catalogCollections["promo-sets"].published;
export function fixture(database?: unknown) {
  Object.assign(process.env, {
    APP_ENV: "development",
    FIREBASE_PROJECT_ID: "caviar-berry-dev",
    CATALOG_SOURCE: "firestore",
    CHECKOUT_ENABLED: "true",
    PROMO_SETS_ENABLED: "true",
    PROMO_SETS_LOCAL_CATALOG: "false",
    OWNER_NOTIFICATION_EMAILS: "staff@example.com",
  });
  const memory = memoryFirestore();
  const records = structuredClone(initialCaviar());
  for (const row of records) {
    for (const pack of row.data.copy.ua.variants) {
      pack.available = true;
      row.data.copy.en.variants.find((v) => v.id === pack.id)!.available = true;
      row.data.stock[pack.id] = {
        quantity: 100,
        reserved: 0,
        batches: [
          { code: "A", expiresOn: "2026-11-20", quantity: 1 },
          { code: "B", expiresOn: "2028-01-02", quantity: 99 },
        ],
      };
    }
    memory.rows.set(jars + "/" + row.id, { ...row });
  }
  const rows = structuredClone(christmasSets);
  for (const row of rows)
    memory.rows.set(
      sets + "/" + row.id,
      row as unknown as Record<string, unknown>,
    );
  const products = records.map((r) =>
    productView(r.data, "ua", "2026-12-15", true),
  );
  const views = promoSetViews(rows, christmasCampaign.id, products, "ua");
  const set = (id: string, n = 1) =>
    cartLine(
      views.find((v) => v.id === id)!,
      n,
    );
  const loose = { variantId: "sterlet-50", quantity: 1 };
  const input = (
    items: OrderInput["items"] = [set("christmas"), set("anti-stress"), loose],
  ): OrderInput => {
    const sum = cartSummary(items, products, views).subtotalMinor;
    return {
      contact: {
        name: "Test Customer",
        phone: "+380991234567",
        email: "test@example.com",
        city: "Київ",
        address: "1",
        delivery: "branch",
        payment: "online",
        consent: true,
        comment: "",
      },
      items,
      locale: "ua",
      expectedSubtotalMinor: sum,
      expectedTotalMinor: sum,
    };
  };
  const delivery: string[] = [],
    alerts: unknown[][] = [],
    stale: unknown[][] = [];
  let invalidated: MonoInvoice | undefined;
  const mocks = {
    ...(database !== undefined && {
      [resolve("src/content/christmas-sets.ts")]: {
        christmasSets,
        christmasCampaign: {
          ...christmasCampaign,
          startsOn: "2000-01-01",
          endsOn: "2099-01-01",
        },
      },
    }),
    "next/cache": {
      unstable_cache: (fn: unknown) => fn,
      revalidateTag: (...args: unknown[]) => stale.push(args),
    },
    [resolve("src/lib/server/firestore.ts")]: {
      firebaseAdminDatabase: () => database ?? memory.db,
    },
    [resolve("src/lib/server/catalog/storefront.ts")]: {
      freshCaviar: async () => products,
      managedCatalogEnabled: () => true,
    },
    [resolve("src/lib/server/delivery/nova-poshta.ts")]: {
      resolveDelivery: async (c: OrderInput["contact"], tx: unknown) => {
        delivery.push(c.delivery + (tx ? "-tx" : ""));
        return { city: "Київ", destination: "Test" };
      },
    },
    [resolve("src/lib/server/notify/telegram.ts")]: {
      notify: (...args: unknown[]) => alerts.push(args),
    },
    [resolve("src/lib/server/payments/mono.ts")]: {
      assertMonoReady: () => {},
      createMonoInvoice: async () => ({
        invoiceId: "test",
        pageUrl: "https://pay.monobank.ua/test",
      }),
      invalidateMonoInvoice: async () => invalidated,
    },
    "firebase-admin/firestore": {
      FieldValue: { delete: () => ({ __delete: true }) },
    },
  };
  const { createOrder } = serverModule<
    typeof import("../../src/lib/server/checkout/create-order.ts")
  >("src/lib/server/checkout/create-order.ts", mocks);
  const payment = serverModule<
    typeof import("../../src/lib/server/checkout/payment.ts")
  >("src/lib/server/checkout/payment.ts", mocks);
  const stock = (id = "sterlet-50") =>
    (
      memory.rows.get(jars + "/" + id.split("-")[0])!
        .data as (typeof records)[number]["data"]
    ).stock[id]!;
  const jobs = () =>
    [...memory.rows.keys()].filter(
      (k) => k.startsWith("mailJobs/") || k.includes("/notifications/"),
    );
  return {
    ...memory,
    mocks,
    delivery,
    alerts,
    stale,
    stock,
    jobs,
    rowsBySet: rows,
    payment,
    input,
    loose,
    set,
    create: (data = input(), key: string = randomUUID()) =>
      createOrder(data, key, "test"),
    invalidate: (v: MonoInvoice) => {
      invalidated = v;
    },
  };
}
export function event(
  order: Order,
  status: MonoInvoice["status"] = "success",
  delay = 1000,
): MonoInvoice {
  return {
    invoiceId: "test",
    reference: order.id,
    amount: order.totalMinor,
    ccy: 980,
    status,
    modifiedDate: new Date(order.createdAt + delay).toISOString(),
  };
}

export function checkout(f: ReturnType<typeof fixture>) {
  const tasks: (() => Promise<void>)[] = [];
  const jobs = serverModule<typeof import("../../src/lib/server/mail/jobs.ts")>(
    "src/lib/server/mail/jobs.ts",
    f.mocks,
  );
  const { POST } = serverModule<
    typeof import("../../src/app/api/checkout/route.ts")
  >("src/app/api/checkout/route.ts", {
    ...f.mocks,
    "next/headers": {
      cookies: async () => ({ get: () => undefined, set: () => {} }),
    },
    "next/server": { after: (task: () => Promise<void>) => tasks.push(task) },
    [resolve("src/lib/server/mail/jobs.ts")]: {
      queueOwnerMail: jobs.queueOwnerMail,
      deliverMailJobs: async () => {},
    },
    [resolve("src/lib/server/orders/notifications.ts")]: {
      deliverOrderNotifications: async () => {},
    },
    [resolve("src/lib/server/catalog/promo-sets.ts")]: {
      freshPromoSets: async () => [],
    },
  });
  let address = 0;
  return async (data: OrderInput, key: string = randomUUID()) => {
    const response = await POST(
      new Request("http://localhost/api/checkout", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://localhost",
          "idempotency-key": key,
          "x-storefront-locale": data.locale,
          "x-forwarded-for": "127.0.0." + ++address,
        },
        body: JSON.stringify(data),
      }),
    );
    for (const task of tasks.splice(0)) await task();
    return response;
  };
}
