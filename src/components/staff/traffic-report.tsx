"use client";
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

const packMeasures = [
  { key: "views", label: "Перегляди" },
  { key: "added", label: "У кошик" },
  { key: "units", label: "Куплено" },
] as const;

export function TrafficReport({
  period,
  loadAction,
  purchased,
  partial,
}: {
  period: PaymentPeriod;
  loadAction: (period: PaymentPeriod) => Promise<TrafficResult>;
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
    { name: string; views: number; added: number; units: number }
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
  const ordered = [...packs].sort(
    ([, a], [, b]) =>
      b.units - a.units || b.added - a.added || b.views - a.views,
  );
  const max = Math.max(
    1,
    ...ordered.map(([, r]) => Math.max(r.views, r.added, r.units)),
  );
  return (
    <div className={styles.traffic}>
      <h3>Трафік і товари</h3>
      <section className={styles.panel}>
        <h4>Сеанси за днями</h4>
        <strong className={styles.figure}>{ga?.total ?? "—"}</strong>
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
          title="Джерела сеансів"
          rows={(ga?.sources ?? []).map((row) => ({
            key: row.name,
            content: (
              <>
                <span>
                  {row.name === "(direct) / (none)"
                    ? "Прямі переходи"
                    : row.name}
                </span>
                <i
                  className={styles.bar}
                  style={{
                    width:
                      (100 * row.count) / Math.max(1, ga!.sources[0]!.count) +
                      "%",
                  }}
                />
                <b>
                  {row.count} ·{" "}
                  {Math.round((100 * row.count) / Math.max(1, ga!.total))}%
                </b>
              </>
            ),
          }))}
        >
          {!ga?.sources.length && (
            <small>
              {ga ? "Немає даних за період." : "Джерело даних · GA4"}
            </small>
          )}
        </AnalyticsList>
        <AnalyticsList
          title="Інтерес до фасувань"
          rows={ordered.map(([sku, row]) => ({
            key: sku,
            content: (
              <div className={styles.pack}>
                <strong>{row.name}</strong>
                <div className={styles.strips}>
                  {packMeasures.map(({ key: field, label }) => {
                    const available =
                      field === "units"
                        ? !!purchased
                        : !!ga && (!ga.partial || row[field] > 0);
                    const limited = field === "units" && partial;
                    return (
                      <div key={field}>
                        <span className={styles.srOnly}>{label}</span>
                        <i
                          className={styles.bar}
                          data-kind={field}
                          style={{
                            width:
                              (available ? (row[field] / max) * 100 : 0) + "%",
                          }}
                        />
                        <b>
                          {available ? (limited ? "≥ " : "") + row[field] : "—"}
                        </b>
                      </div>
                    );
                  })}
                </div>
              </div>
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
          {ga && purchased && !ordered.length && (
            <small>За цей період даних про фасування немає.</small>
          )}
        </AnalyticsList>
      </div>
      <small>
        Перегляди й додавання в кошик · GA4 після згоди. Куплені одиниці ·
        підтверджені оплати магазину.
      </small>
      <div className={styles.checkout}>
        <strong className={styles.figure}>{ga?.checkouts ?? "—"}</strong>
        <div>
          <h4>Початки оформлення</h4>
          <small>Включно з повторними відкриттями</small>
        </div>
      </div>
    </div>
  );
}
