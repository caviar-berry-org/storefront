"use client";

import { useState } from "react";
import type { DashboardPaymentData } from "@/app/(staff)/admin/analytics-actions";
import { spanLabel } from "@/domain/chart";
import type { PaymentPeriod } from "@/domain/payment-report";
import { seoStaffCopy } from "@/i18n/seo-staff-uk";
import { formatMoney } from "@/lib/format-money";
import { staffCopy } from "@/i18n/staff-uk";
import { AnalyticsList } from "./analytics-list";
import { MetricStrips, metricPercent } from "./metric-strips";
import { StaffHelp } from "./staff-help";
import { AnalyticsSeries } from "./analytics-series";
import { StaffBusy, StaffNotice } from "./staff-feedback";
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
const orderPlural = new Intl.PluralRules("uk-UA");
const money = (minor: number) => formatMoney(minor, "ua");
const snapshotDate = new Intl.DateTimeFormat("uk-UA", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "Europe/Kyiv",
});

function PaymentBreakdown({ data, at }: { data: PaymentData; at: number }) {
  const description =
    "Відоме джерело означає, що в оплаченому замовленні збереглася перша UTM-мітка каналу. Без мітки або згоди на аналітику канал може залишитися невідомим.";
  const share = data.count ? data.known / data.count : null;
  return (
    <div className={styles.breakdown}>
      <div>
        <div className={styles.toolbar}>
          <h4>
            Джерело відоме для {data.known} із {data.count}
          </h4>
          <StaffHelp
            compact
            label="Як визначаємо джерело оплати"
            text={description}
          />
        </div>
        {share !== null && (
          <MetricStrips
            variant="coverage"
            name="Підтверджені оплати"
            bars={[
              {
                key: "known",
                label: "З міткою",
                count: data.known + " · " + metricPercent.format(share),
                width: 100 * share,
                detail: (
                  <>
                    <span>Без мітки · {data.count - data.known}</span>
                    <span>{description}</span>
                  </>
                ),
              },
            ]}
          />
        )}
      </div>
      {data.count > 0 && (
        <div className={styles.details}>
          <AnalyticsList
            title="За джерелами"
            detail={
              <time dateTime={new Date(at).toISOString()}>
                на {snapshotDate.format(at)}
              </time>
            }
            help="Кількість замовлень і сума підтверджених оплат за збереженою міткою джерела. «Без мітки» — замовлення без збереженого джерела."
            rows={data.sources.map((row) => ({
              key: row.source,
              content: (
                <>
                  <span>
                    {row.source === "unmarked"
                      ? "Без мітки"
                      : seoStaffCopy.utm.channels[row.source]}
                  </span>
                  <PaymentRowValue
                    count={row.count}
                    totalMinor={row.totalMinor}
                  />
                </>
              ),
            }))}
          />
          <AnalyticsList
            title="За днями"
            help="Кількість замовлень і сума підтверджених оплат за днем оплати."
            rows={data.series
              .filter((day) => day.count)
              .reverse()
              .map((day) => ({
                key: day.firstDay,
                content: (
                  <>
                    <span>{spanLabel(day.firstDay, day.firstDay)}</span>
                    <PaymentRowValue
                      count={day.count}
                      totalMinor={day.totalMinor}
                    />
                  </>
                ),
              }))}
          />
        </div>
      )}
    </div>
  );
}
export type PaymentFailure = keyof typeof problems;

function PaymentRowValue({
  count,
  totalMinor,
}: {
  count: number;
  totalMinor: number;
}) {
  return (
    <span className={styles.paymentRowValue}>
      <b>{number.format(count)}</b> · {money(totalMinor)}
    </span>
  );
}

export function PaymentDashboardReport({
  period,
  snapshot,
  loading,
  failure,
  onRetry,
}: {
  period: PaymentPeriod;
  snapshot?: DashboardPaymentData;
  loading: boolean;
  failure?: PaymentFailure;
  onRetry: () => void;
}) {
  const [measure, setMeasure] = useState<Measure>("count");
  const data = snapshot?.periods[period];
  return (
    <>
      <div className={styles.panel}>
        <div className={styles.paymentPlotHeader}>
          <h3>Оплати за днями</h3>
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
          {data && (
            <dl className={styles.paymentTotals}>
              <div>
                <dt className={styles.srOnly}>Оплачено замовлень</dt>
                <dd>
                  <b>{number.format(data.count)}</b>{" "}
                  {orderPlural.select(data.count) === "many"
                    ? "замовлень"
                    : "замовлення"}
                </dd>
              </div>
              <div>
                <dt className={styles.srOnly}>Сума оплат</dt>
                <dd>{money(data.totalMinor)}</dd>
              </div>
            </dl>
          )}
        </div>
        {data?.count ? (
          <AnalyticsSeries
            key={period}
            label="Оплати за днями"
            days={data.series.map((day) => ({
              ...day,
              value: measure === "count" ? day.count : day.totalMinor / 100,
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
                    type="button"
                    onClick={onRetry}
                  >
                    Спробувати ще раз
                  </button>
                )}
              </StaffNotice>
            ) : (
              <p role="status">За цей період підтверджених оплат немає.</p>
            )}
          </div>
        )}
      </div>
      {data && snapshot && (
        <PaymentBreakdown key={period} data={data} at={snapshot.at} />
      )}
    </>
  );
}
