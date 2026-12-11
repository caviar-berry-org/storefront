"use client";
import { useEffect, useId, useRef, useState } from "react";
import { validCatalogId } from "@/domain/managed-catalog";
import { AdminLink } from "./admin-link";
import styles from "./dashboard-analytics.module.css";

export const packMeasures = [
  { key: "views", label: "Перегляди" },
  { key: "added", label: "У кошик" },
  { key: "units", label: "Куплено" },
] as const;
type Measure = (typeof packMeasures)[number]["key"];
const percent = new Intl.NumberFormat("uk-UA", {
  style: "percent",
  maximumFractionDigits: 1,
});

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
  const [active, setActive] = useState<Measure | null>(null);
  const tipId = useId();
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!active) return;
    function dismiss(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setActive(null);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") setActive(null);
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [active]);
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
      ? percent.format(row[numerator] / row[denominator])
      : null;
  }
  return (
    <div className={styles.pack} ref={root}>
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
      <div className={styles.strips}>
        {packMeasures.map(({ key, label }) => {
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
          const empty = !available
            ? "Дані недоступні"
            : !complete && key !== "views"
              ? "Для відсотка бракує даних"
              : key !== "views" && !fromViews && !fromCart
                ? key === "units"
                  ? "Переглядів і додавань не було"
                  : "Переглядів не було"
                : null;
          return (
            <div className={styles.strip} key={key}>
              <button
                type="button"
                aria-label={row.name + " · " + label + " · " + count}
                aria-describedby={active === key ? tipId : undefined}
                data-active={active === key || undefined}
                onPointerEnter={(e) => {
                  if (e.pointerType === "mouse") setActive(key);
                }}
                onPointerLeave={(e) => {
                  if (
                    e.pointerType === "mouse" &&
                    document.activeElement !== e.currentTarget
                  )
                    setActive(null);
                }}
                onFocus={() => setActive(key)}
                onBlur={() => setActive(null)}
                onClick={() => setActive(key)}
              >
                <span
                  className={styles.track}
                  data-missing={!available || undefined}
                >
                  <i
                    className={styles.bar}
                    data-kind={key}
                    style={{
                      width: (available ? (100 * row[key]) / max : 0) + "%",
                    }}
                  />
                </span>
                <b>{count}</b>
              </button>
              {active === key && (
                <div id={tipId} role="tooltip" className={styles.packTip}>
                  <strong>{available ? `${label} · ${count}` : label}</strong>
                  {empty && <span>{empty}</span>}
                  {fromViews && <span>Від переглядів · {fromViews}</span>}
                  {fromCart && <span>Від доданих одиниць · {fromCart}</span>}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
