"use client";
import type { DashboardPaymentResult } from "@/app/(staff)/admin/analytics-actions";
import { useEffect, useRef, useState } from "react";
import type { TrafficResult } from "@/app/(staff)/admin/traffic-action";
import {
  closedCalendarWindow,
  type PaymentPeriod,
} from "@/domain/payment-report";
import { AnalyticsSeries } from "./analytics-series";
import { AnalyticsList } from "./analytics-list";
import { StaffBusy } from "./staff-feedback";
import styles from "./dashboard-analytics.module.css";

import { PackRow, packMeasures } from "./pack-row";
import { useChartHeight } from "./use-chart-height";
import { StaffHelp } from "./staff-help";

import { MetricStrips, metricPercent } from "./metric-strips";

const channelHelp = new Map([
  ["organic", "Перехід зі звичайних результатів пошуку."],
  ["referral", "Перехід за посиланням з іншого сайту."],
  ["social", "Перехід із соцмережі за міткою social."],
  ["ai-assistant", "Перехід із відповіді ШІ-асистента."],
  ["paid", "Посилання з міткою платного просування."],
  ["cpc", "Рекламна кампанія з оплатою за клік."],
  ["email", "Перехід за посиланням у листі."],
  ["debug", "Перевірка налаштувань аналітики."],
]);

function sessionSource(
  name: string,
  count: number,
  total: number,
  partial: boolean,
) {
  const direct = name === "(direct) / (none)";
  const label = direct ? "Прямі переходи" : name;
  const hint = direct
    ? "GA4 не визначив джерела. Це може бути закладка або введена вручну адреса."
    : (channelHelp.get(name.split(" / ")[1] ?? "") ??
      "Джерело й канал переходу за даними GA4.");
  const share = total > 0 && !partial ? count / total : null;
  return (
    <MetricStrips
      variant="source"
      name={label}
      bars={[
        {
          key: "sessions",
          label: "Сеанси",
          count:
            share === null
              ? String(count)
              : count + " · " + metricPercent.format(share),
          width: share === null ? null : 100 * share,
          detail: (
            <>
              <span>{label}</span>
              <span>{hint}</span>
              {share === null && <span>Для частки бракує повних даних.</span>}
            </>
          ),
        },
      ]}
    />
  );
}

const maxSourcePreview = 6;
export function TrafficReport({
  period,
  loadAction,
  purchased,
  canOpenInventory,
  catalog,
  partial,
}: {
  period: PaymentPeriod;
  loadAction: (period: PaymentPeriod) => Promise<TrafficResult>;
  catalog: DashboardPaymentResult["catalog"] | undefined;
  canOpenInventory: boolean;
  purchased?: { sku: string; name: string; units: number }[];
  partial?: boolean;
}) {
  const cache = useRef(new Map<string, Promise<TrafficResult>>());
  const [response, setResponse] = useState<{
    key: string;
    result: TrafficResult;
  }>();
  const [attempt, setAttempt] = useState(0);
  const window = closedCalendarWindow(period);
  const key = period + "-" + window.to;
  useEffect(() => {
    let current = true;
    let request = cache.current.get(key);
    if (!request) {
      request = loadAction(period).catch(
        () => ({ error: "unavailable" }) as const,
      );
      cache.current.set(key, request);
    }
    request.then((result) => {
      if ("error" in result && result.error) cache.current.delete(key);
      if (current) setResponse({ key, result });
    });
    return () => {
      current = false;
    };
  }, [period, key, loadAction, attempt]);
  const result = response?.key === key ? response.result : undefined;
  const reportHeight = useChartHeight(!result);
  const ga = result && "data" in result ? result.data : undefined;
  const error = result && "error" in result ? result.error : undefined;
  const missing =
    error === "unconfigured"
      ? "Читання звітів GA4 ще не підключено."
      : error === "denied"
        ? "GA4 не надав доступ до звітів."
        : error === "session"
          ? "Увійдіть до адмінки повторно."
          : "Звіт GA4 тимчасово недоступний.";
  const daily = new Map(ga?.daily.map((row) => [row.day, row.value]));
  const packs = new Map<
    string,
    {
      name: string;
      productId?: string;
      views: number;
      added: number;
      units: number;
    }
  >();
  for (const item of ga?.items ?? [])
    packs.set(item.sku, { ...item, units: 0 });
  for (const item of purchased ?? []) {
    const row = packs.get(item.sku) ?? {
      name: item.name,
      views: 0,
      added: 0,
      units: 0,
    };
    row.units = item.units;
    row.name = item.name;
    packs.set(item.sku, row);
  }
  for (const pack of catalog ?? []) {
    const observed = packs.get(pack.sku);
    packs.set(pack.sku, {
      views: 0,
      added: 0,
      units: 0,
      ...observed,
      name: pack.name,
      productId: pack.productId,
    });
  }
  const ordered = [...packs].sort(
    ([, a], [, b]) =>
      b.units - a.units || b.added - a.added || b.views - a.views,
  );
  const max = Math.max(
    1,
    ...ordered.map(([, r]) => Math.max(r.views, r.added, r.units)),
  );
  const sourceList = useRef<HTMLDivElement>(null);
  const packList = useRef<HTMLDivElement>(null);
  const [previewRows, setPreviewRows] = useState(3);
  const sourceCount = ga?.sources.length ?? 0;
  const packCount = ordered.length;
  useEffect(() => {
    const source = sourceList.current;
    const packs = packList.current;
    if (!source || !packs) return;
    const packPreview = packs.querySelector(":scope > ul");
    if (!sourceCount || !packPreview) {
      setPreviewRows(3);
      return;
    }
    const rowSelector = ":scope > ul > li, :scope > [data-expanded] > ul > li";
    const measure = () => {
      const rows = [...source.querySelectorAll(rowSelector)].slice(
        0,
        maxSourcePreview,
      );
      const sourceTop = source.getBoundingClientRect().top;
      const packsTop = packs.getBoundingClientRect().top;
      if (!rows.length || Math.abs(sourceTop - packsTop) > 1) {
        setPreviewRows(3);
        return;
      }
      let remaining =
        packPreview.getBoundingClientRect().bottom -
        packsTop -
        (rows[0]!.getBoundingClientRect().top - sourceTop);
      let visible = 0;
      for (const row of rows) {
        remaining -= row.getBoundingClientRect().height;
        if (remaining < -1) break;
        visible++;
      }
      setPreviewRows(Math.max(3, visible));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(source);
    observer.observe(packPreview);
    measure();
    return () => observer.disconnect();
  }, [key, sourceCount, packCount]);
  return (
    <div className={styles.traffic} ref={reportHeight} aria-busy={!result}>
      <section className={styles.panel}>
        <div className={styles.trafficHeading}>
          <div>
            <h3>Сеанси за днями</h3>
            <strong className={styles.figure}>{ga?.total ?? "—"}</strong>
          </div>
          <div className={styles.checkout}>
            <span>Початки оформлення</span>
            <strong>{ga?.checkouts ?? "—"}</strong>
            <StaffHelp
              compact
              label="Про початки оформлення"
              text="GA4 рахує відкриття оформлення після згоди на аналітику, включно з повторними. Підтверджені оплати показані в окремому блоці."
            />
          </div>
        </div>
        {ga?.daily.length ? (
          <AnalyticsSeries
            line
            label="Сеанси за днями"
            days={window.days.map((day) => {
              const value =
                daily.get(day.firstDay.replaceAll("-", "")) ??
                (ga.partial ? null : 0);
              return {
                ...day,
                value,
                detail: value === null ? "Немає даних" : "Сеанси: " + value,
              };
            })}
          />
        ) : (
          <div className={styles.trafficState}>
            {!result ? (
              <StaffBusy />
            ) : ga ? (
              "За період немає даних про сеанси."
            ) : (
              <div role="status">
                {missing}{" "}
                {error === "unavailable" && (
                  <button
                    type="button"
                    className={styles.retry}
                    onClick={() => {
                      setResponse(undefined);
                      setAttempt((n) => n + 1);
                    }}
                  >
                    Повторити
                  </button>
                )}
              </div>
            )}
          </div>
        )}
        {ga && (
          <small>
            GA4 ·{" "}
            {new Intl.DateTimeFormat("uk-UA", {
              dateStyle: "short",
              timeStyle: "short",
              timeZone: "Europe/Kyiv",
            }).format(ga.at)}{" "}
            · Останні дні можуть уточнюватися.
            {ga.partial ? " Звіт має обмежене покриття." : ""}
          </small>
        )}
      </section>
      <div className={styles.details} key={key}>
        <AnalyticsList
          heading="h3"
          panelRef={sourceList}
          limit={previewRows}
          measureRows={maxSourcePreview}
          title="Джерела сеансів"
          help="Джерело даних · GA4. Показує кількість і частку сеансів за джерелом і каналом після згоди на аналітику."
          rows={
            ga
              ? ga.sources.map((row) => ({
                  key: row.name,
                  content: sessionSource(
                    row.name,
                    row.count,
                    ga.total,
                    !!ga.partial,
                  ),
                }))
              : []
          }
        >
          {ga && !ga.sources.length && <small>Немає даних за період.</small>}
          {error && <small>Дані джерел недоступні.</small>}
        </AnalyticsList>
        <AnalyticsList
          heading="h3"
          panelRef={packList}
          title="Інтерес до фасувань"
          help="Перегляди й додані одиниці — з GA4 після згоди. Куплені одиниці — з підтверджених оплат. Відсоток порівнює кількості за період. Охоплення джерел різне, тому співвідношення може перевищувати 100 %. 0 — дій не зафіксовано, — дані недоступні, ≥ — відома лише частина."
          rows={ordered.map(([sku, row]) => ({
            key: sku,
            content: (
              <PackRow
                sku={sku}
                row={row}
                max={max}
                canOpenInventory={canOpenInventory}
                hasTraffic={!!ga}
                limitedTraffic={!!ga?.partial}
                hasSales={!!purchased}
                limitedSales={!!partial}
              />
            ),
          }))}
        >
          <div className={styles.legend}>
            {packMeasures.map(({ key, label }) => (
              <span key={key}>
                <i className={styles.bar} data-kind={key} />
                {label}
              </span>
            ))}
          </div>
          {partial && <small>Для частини оплат фасування невідоме.</small>}
          {catalog?.length === 0 && !ordered.length && (
            <small>У каталозі поки немає фасувань.</small>
          )}
        </AnalyticsList>
      </div>
    </div>
  );
}
