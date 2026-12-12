"use client";
import { useId, useRef, useState } from "react";
import type { loadGeoReport } from "@/app/(staff)/admin/geo-action";
import type { GeoRow } from "@/domain/geo-report";
import { spanLabel } from "@/domain/chart";
import { MetricStrips, metricPercent } from "./metric-strips";
import { AnalyticsList } from "./analytics-list";
import { ChartMask, ChartEntrance } from "./chart-reveal";
import { StaffHelp } from "./staff-help";
import { StaffBusy } from "./staff-feedback";
import styles from "./dashboard-analytics.module.css";

const number = new Intl.NumberFormat("uk-UA");
function GeoRanking({
  regions = false,
  rows,
  available,
  limitedViews,
  pendingOrders = 0,
}: {
  regions?: boolean;
  rows: GeoRow[];
  available: boolean;
  limitedViews: boolean;
  pendingOrders?: number;
}) {
  const measures = regions
    ? (["views", "orders"] as const)
    : (["views"] as const);
  const labels = { views: "Перегляди", orders: "Оплачені замовлення" };
  const max = Math.max(
    1,
    ...rows.map((row) => Math.max(row.views ?? 0, row.orders ?? 0)),
  );
  const totals = {
    views: limitedViews
      ? 0
      : rows.reduce((sum, row) => sum + (row.views ?? 0), 0),
    orders: pendingOrders
      ? 0
      : rows.reduce((sum, row) => sum + (row.orders ?? 0), 0),
  };
  return (
    <AnalyticsList
      title={regions ? "Області України" : "Країни світу"}
      heading="h3"
      help={
        regions
          ? "Перегляди сторінок за місцем відвідування в GA4 і кількість оплачених замовлень за областю доставки. Смуги мають спільну шкалу. Київ і Київська область рахуються окремо. Частку переглядів рахуємо серед переглядів в Україні, частку оплат — серед усіх оплат за період. Невідомі місця винесено в останній рядок."
          : "Перегляди сторінок за країною відвідування в GA4 після згоди на аналітику. Повторні перегляди враховано."
      }
      rows={rows.map((row) => ({
        key: row.name,
        content: (
          <div className={styles.geoRow}>
            <span>{row.name}</span>
            <MetricStrips
              name={row.name}
              bars={measures.map((key) => {
                const count = row[key];
                const total = totals[key];
                return {
                  key,
                  label: labels[key],
                  count: count == null ? "—" : number.format(count),
                  width: count == null ? null : (100 * count) / max,
                  detail:
                    count != null && total > 0 ? (
                      <span>
                        {key === "views" ? "Частка переглядів" : "Частка оплат"}{" "}
                        · {metricPercent.format(count / total)}
                      </span>
                    ) : undefined,
                };
              })}
            />
          </div>
        ),
      }))}
    >
      <div className={styles.legend}>
        {measures.map((key) => (
          <span key={key}>
            <i className={styles.bar} data-kind={key} />
            {labels[key]}
          </span>
        ))}
      </div>
      {!rows.length && (
        <small>
          {available ? "За період немає даних." : "Дані недоступні."}
        </small>
      )}
    </AnalyticsList>
  );
}

export function GeoReport({
  loadAction,
}: {
  loadAction: typeof loadGeoReport;
}) {
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<
    Awaited<ReturnType<typeof loadGeoReport>> | { error: "unavailable" }
  >();
  async function open() {
    setBusy(true);
    heading.current?.focus({ preventScroll: true });
    try {
      setResult(await loadAction());
    } catch {
      setResult({ error: "unavailable" });
    } finally {
      setBusy(false);
    }
  }
  const data = result && "data" in result ? result.data : undefined;
  const session = result?.error === "session";
  const problem = session
    ? "Увійдіть до адмінки повторно."
    : !data
      ? "Не вдалося завантажити географію."
      : [
          !data.hasViews && "Перегляди GA4 недоступні.",
          !data.hasOrders && "Дані оплат недоступні.",
          data.pendingOrders > 0 &&
            "Частина областей доставки ще не визначена.",
        ]
          .filter(Boolean)
          .join(" ");
  return (
    <section className={styles.section} aria-labelledby={id}>
      <div className={styles.surface}>
        <div className={styles.chartHeader}>
          <h2 id={id} ref={heading} tabIndex={-1}>
            Географія
          </h2>
          <small>{data ? spanLabel(data.first, data.last) : "30 днів"}</small>
          <StaffHelp
            label="Про географію"
            text="Останні 30 завершених днів. Рейтинг упорядковано за переглядами, за однакової кількості — за оплатами. Географія відвідування і доставки може різнитися."
          />
        </div>
        {!result && !busy ? (
          <ChartMask
            label="Переглянути географію"
            onReveal={() => void open()}
          />
        ) : (
          <ChartEntrance>
            {busy && <StaffBusy />}
            {data && (
              <>
                <div className={styles.details}>
                  <GeoRanking
                    rows={data.countries}
                    available={data.hasViews}
                    limitedViews={data.limitedViews}
                  />
                  <GeoRanking
                    regions
                    rows={data.regions}
                    available={data.hasOrders || data.hasViews}
                    limitedViews={data.limitedViews}
                    pendingOrders={data.pendingOrders}
                  />
                </div>
                {data.limitedViews && (
                  <small>GA4 надав неповні дані про місця відвідування.</small>
                )}
              </>
            )}
            {!busy && problem && (
              <div role="status">
                {problem}{" "}
                {!session && (
                  <button
                    type="button"
                    className={styles.retry}
                    onClick={() => void open()}
                  >
                    Повторити
                  </button>
                )}
              </div>
            )}
          </ChartEntrance>
        )}
      </div>
    </section>
  );
}
