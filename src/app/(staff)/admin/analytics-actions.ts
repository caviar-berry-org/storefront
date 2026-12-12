"use server";

import { storefrontCaviar } from "@/lib/server/catalog/storefront";
import { isTestProduct } from "@/domain/catalog";
import { readPaymentReport } from "@/lib/server/payment-report";
import { getStaffSession } from "@/lib/server/staff-session";

export async function loadDashboardPayments() {
  if (!(await getStaffSession()))
    return { error: "session", catalog: null } as const;
  const [report, catalog] = await Promise.all([
    readPaymentReport(),
    storefrontCaviar("ua")
      .then((products) =>
        products
          .filter((product) => !isTestProduct(product))
          .flatMap((product) =>
            product.variants.map((pack) => ({
              sku: pack.id,
              productId: product.id,
              name: product.name + " · " + pack.weightGrams + " г",
            })),
          ),
      )
      .catch(() => null),
  ]);
  if (report.error) return { error: report.error, catalog };
  return { periods: report.periods, at: report.at, to: report.to, catalog };
}

export type DashboardPaymentResult = Awaited<
  ReturnType<typeof loadDashboardPayments>
>;
export type DashboardPaymentData = Extract<
  DashboardPaymentResult,
  { periods: unknown }
>;
