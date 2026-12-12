"use client";
import { MetricStrips, metricPercent } from "./metric-strips";
import { validCatalogId } from "@/domain/managed-catalog";
import { AdminLink } from "./admin-link";
import styles from "./dashboard-analytics.module.css";

export const packMeasures = [
  { key: "views", label: "Перегляди" },
  { key: "added", label: "У кошик" },
  { key: "units", label: "Куплено" },
] as const;
type Measure = (typeof packMeasures)[number]["key"];
export function PackRow({
  sku,
  row,
  max,
  canOpenInventory,
  hasTraffic,
  limitedTraffic,
  hasSales,
  limitedSales,
}: {
  sku: string;
  row: Record<Measure, number> & { name: string; productId?: string };
  max: number;
  canOpenInventory: boolean;
  hasTraffic: boolean;
  limitedTraffic: boolean;
  hasSales: boolean;
  limitedSales: boolean;
}) {
  const weight = row.name.match(
    /^(.*?)(?:\s*·\s*)(\d+(?:[.,]\d+)?\s*(?:г|кг|g|kg))$/iu,
  );
  const label = weight ? (
    <>
      {weight[1]} <span className={styles.weight}>· {weight[2]}</span>
    </>
  ) : (
    row.name
  );
  const href =
    canOpenInventory && validCatalogId(row.productId) && validCatalogId(sku)
      ? `/admin/products/inventory/${row.productId}/${sku}`
      : undefined;
  function ratio(numerator: Measure, denominator: Measure) {
    return row[denominator] > 0
      ? metricPercent.format(row[numerator] / row[denominator])
      : null;
  }
  return (
    <div className={styles.pack}>
      <strong className={styles.packName}>
        {href ? (
          <AdminLink
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            title={"Залишки · " + row.name}
          >
            {label}
          </AdminLink>
        ) : (
          label
        )}
      </strong>
      <MetricStrips
        name={row.name}
        bars={packMeasures.map(({ key, label }) => {
          const available =
            key === "units"
              ? hasSales && (!limitedSales || row.units > 0)
              : hasTraffic && (!limitedTraffic || row[key] > 0);
          const count = available
            ? (key === "units" && limitedSales ? "≥ " : "") + row[key]
            : "—";
          const complete =
            hasTraffic &&
            !limitedTraffic &&
            (key !== "units" || (hasSales && !limitedSales));
          const fromViews =
            complete && key !== "views" ? ratio(key, "views") : null;
          const fromCart =
            complete && key === "units" ? ratio(key, "added") : null;
          const empty =
            !complete && key !== "views"
              ? "Для відсотка бракує даних"
              : key !== "views" && !fromViews && !fromCart
                ? key === "units"
                  ? "Переглядів і додавань не було"
                  : "Переглядів не було"
                : null;
          return {
            key,
            label,
            count,
            width: available ? (100 * row[key]) / max : null,
            detail: (
              <>
                {empty && <span>{empty}</span>}
                {fromViews && <span>Від переглядів · {fromViews}</span>}
                {fromCart && <span>Від доданих одиниць · {fromCart}</span>}
              </>
            ),
          };
        })}
      />
    </div>
  );
}
