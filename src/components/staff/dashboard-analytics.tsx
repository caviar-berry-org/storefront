"use client";

import { useId, useRef, useState } from "react";
import type {
  DashboardPaymentResult,
  DashboardPaymentData,
} from "@/app/(staff)/admin/analytics-actions";
import { spanLabel } from "@/domain/chart";
import { AnalyticsSeries } from "./analytics-series";
import { AnalyticsList } from "./analytics-list";
import { TrafficReport } from "./traffic-report";
import type { loadTraffic } from "@/app/(staff)/admin/traffic-action";
import {
  closedCalendarWindow,
  paymentPeriods,
  type PaymentPeriod,
} from "@/domain/payment-report";
import { seoStaffCopy } from "@/i18n/seo-staff-uk";
import { staffCopy } from "@/i18n/staff-uk";
import { ChartReveal } from "./chart-reveal";
import { MetricValue } from "./metric-value";
import { StaffBusy, StaffNotice } from "./staff-feedback";
import { StaffHelp } from "./staff-help";
import styles from "./dashboard-analytics.module.css";

const problems = {
  session: staffCopy.dashboard.trend.sessionLost,
  index: "Індекс дат оплат ще недоступний.",
  limit: "У вибірці понад 500 записів. Підсумок тимчасово недоступний.",
  incomplete: "Дані окремих замовлень неповні. Підсумок тимчасово недоступний.",
  unavailable: "Дані оплат тимчасово недоступні.",
};

type PaymentData = DashboardPaymentData["periods"][PaymentPeriod];
type Measure = "count" | "totalMinor";

const number = new Intl.NumberFormat("uk-UA");
const money = (minor: number) => number.format(minor / 100) + " грн";
const snapshotDate = new Intl.DateTimeFormat("uk-UA", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "Europe/Kyiv",
});

function PaymentBreakdown({ data }: { data: PaymentData }) {
  return (
    <div className={styles.breakdown}>
      <h4>
        Джерело відоме для {data.known} із {data.count}
      </h4>
      <div className={styles.coverage} aria-hidden="true">
        <span
          style={{
            width: (data.count ? (100 * data.known) / data.count : 0) + "%",
          }}
        />
      </div>
      {data.count > 0 && (
        <div className={styles.details}>
          <AnalyticsList
            title="За джерелами"
            rows={data.sources.map((row) => ({
              key: row.source,
              content: (
                <>
                  <span>
                    {row.source === "unmarked"
                      ? "Без мітки"
                      : seoStaffCopy.utm.channels[row.source]}
                  </span>
                  <b>
                    {row.count} · {money(row.totalMinor)}
                  </b>
                </>
              ),
            }))}
          />
          <AnalyticsList
            title="За днями"
            rows={data.series
              .filter((day) => day.count)
              .reverse()
              .map((day) => ({
                key: day.firstDay,
                content: (
                  <>
                    <span>{spanLabel(day.firstDay, day.firstDay)}</span>
                    <b>
                      {day.count} · {money(day.totalMinor)}
                    </b>
                  </>
                ),
              }))}
          />
        </div>
      )}
    </div>
  );
}
export function DashboardAnalytics({
  loadAction,
  trafficAction,
  canOpenInventory,
}: {
  canOpenInventory: boolean;
  trafficAction: typeof loadTraffic;
  loadAction: () => Promise<DashboardPaymentResult>;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [period, setPeriod] = useState<PaymentPeriod>(30);
  const [measure, setMeasure] = useState<Measure>("count");
  const [catalog, setCatalog] = useState<DashboardPaymentResult["catalog"]>();
  const [snapshot, setSnapshot] = useState<DashboardPaymentData>();
  const [failure, setFailure] = useState<keyof typeof problems>();
  const [loading, setLoading] = useState(false);
  const inFlight = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const data = loading ? undefined : snapshot?.periods[period];

  const days = open ? closedCalendarWindow(period).days : undefined;

  async function load() {
    if (
      inFlight.current ||
      (catalog !== null && snapshot?.to === closedCalendarWindow(30).to)
    )
      return;
    inFlight.current = true;
    setLoading(true);
    setFailure(undefined);
    try {
      const result = await loadAction();
      setCatalog(result.catalog);
      if ("error" in result && result.error) {
        setSnapshot(undefined);
        setFailure(result.error);
      } else {
        setSnapshot(result);
      }
    } catch {
      setCatalog(null);
      setSnapshot(undefined);
      setFailure("unavailable");
    } finally {
      setLoading(false);
      inFlight.current = false;
    }
  }

  return (
    <section className={styles.section} aria-labelledby={id}>
      <div className={styles.surface}>
        <div className={styles.chartHeader}>
          <h2 id={id} ref={heading} tabIndex={-1}>
            Аналітика магазину
          </h2>
          {open && (
            <div className={styles.periods} role="group" aria-label="Період">
              {paymentPeriods.map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={option === period}
                  onClick={() => {
                    setPeriod(option);
                    if (snapshot && snapshot.to !== closedCalendarWindow(30).to)
                      void load();
                  }}
                >
                  {option} днів
                </button>
              ))}
            </div>
          )}
          {days && (
            <small>
              {spanLabel(days[0]!.firstDay, days.at(-1)!.firstDay)} включно ·
              Київ
            </small>
          )}
          <StaffHelp
            label="Про аналітику магазину"
            text="Період охоплює завершені календарні дні за Києвом. GA4 показує інтерес відвідувачів після аналітичної згоди. Оплачені одиниці рахуємо за датою підтвердження оплати в магазині."
          />
        </div>
        {!open ? (
          <div className={styles.mask}>
            <ChartReveal
              label="Переглянути аналітику магазину"
              onReveal={() => {
                setOpen(true);
                heading.current?.focus({ preventScroll: true });
                void load();
              }}
            />
          </div>
        ) : (
          <>
            <TrafficReport
              catalog={catalog}
              canOpenInventory={canOpenInventory}
              period={period}
              loadAction={trafficAction}
              purchased={data?.packs}
              partial={data?.packsPartial}
            />
            {catalog === null && failure !== "session" && (
              <StaffNotice message="Повний перелік фасувань тимчасово недоступний.">
                <button
                  type="button"
                  className={styles.retry}
                  onClick={() => void load()}
                  disabled={loading}
                >
                  Оновити перелік
                </button>
              </StaffNotice>
            )}
            <div className={styles.toolbar}>
              <h3>Підтверджені оплати</h3>
              <StaffHelp
                label="Як рахуються оплати"
                text="Враховуємо дату підтвердження й чинний статус оплати, зокрема для спірних та скасованих замовлень. Тестові замовлення й оплати зі статусом повернення виключено. Часткові або ручні повернення можуть бути відсутні у звіті."
              />
            </div>
            <div className={styles.metrics}>
              <div>
                <h4>Оплачено замовлень</h4>
                <MetricValue
                  name={`payment-count-${period}`}
                  value={data?.count}
                  currency={false}
                />
              </div>
              <div>
                <h4>Сума оплат, грн</h4>
                <MetricValue
                  name={`payment-total-${period}`}
                  value={data?.totalMinor}
                  currency
                />
              </div>
            </div>
            <div className={styles.panel}>
              <div className={styles.toolbar}>
                <h4>Оплати за днями</h4>
                <div
                  className={styles.periods}
                  role="group"
                  aria-label="Показник графіка"
                >
                  {(["count", "totalMinor"] as const).map((key) => (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={measure === key}
                      onClick={() => setMeasure(key)}
                    >
                      {key === "count" ? "Кількість" : "Сума"}
                    </button>
                  ))}
                </div>
              </div>
              {data?.count ? (
                <AnalyticsSeries
                  key={period}
                  label="Оплати за днями"
                  days={data.series.map((day) => ({
                    ...day,
                    value:
                      measure === "count" ? day.count : day.totalMinor / 100,
                    detail: day.count + " оплат · " + money(day.totalMinor),
                  }))}
                />
              ) : (
                <div className={styles.trafficState}>
                  {loading ? (
                    <StaffBusy />
                  ) : failure ? (
                    <StaffNotice message={problems[failure]}>
                      {failure === "unavailable" && (
                        <button
                          className={styles.retry}
                          onClick={() => void load()}
                        >
                          Спробувати ще раз
                        </button>
                      )}
                    </StaffNotice>
                  ) : (
                    <p role="status">
                      За цей період підтверджених оплат немає.
                    </p>
                  )}
                </div>
              )}
            </div>
            {data && <PaymentBreakdown key={period} data={data} />}
            {snapshot && (
              <small>
                Дані оплат на {snapshotDate.format(snapshot.at)} за Києвом
              </small>
            )}
          </>
        )}
      </div>
    </section>
  );
}
