"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import type {
  DashboardPaymentResult,
  DashboardPaymentData,
} from "@/app/(staff)/admin/analytics-actions";
import { spanLabel } from "@/domain/chart";
import { TrafficReport } from "./traffic-report";
import type { loadTraffic } from "@/app/(staff)/admin/traffic-action";
import {
  closedCalendarWindow,
  paymentPeriods,
  type PaymentPeriod,
} from "@/domain/payment-report";
import { ChartEntrance, ChartMask } from "./chart-reveal";
import { StaffNotice } from "./staff-feedback";
import { StaffHelp } from "./staff-help";
import {
  PaymentDashboardReport,
  type PaymentFailure,
} from "./payment-dashboard-report";
import styles from "./dashboard-analytics.module.css";

function DashboardReportCard({
  title,
  revealLabel,
  help,
  onRequest,
  children,
}: {
  title: string;
  revealLabel: string;
  help: string;
  onRequest: () => void;
  children: (period: PaymentPeriod) => ReactNode;
}) {
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const [open, setOpen] = useState(false);
  const [period, setPeriod] = useState<PaymentPeriod>(30);
  const days = open ? closedCalendarWindow(period).days : undefined;
  return (
    <section className={styles.section} aria-labelledby={id}>
      <div className={styles.surface}>
        <div className={styles.chartHeader}>
          <h2 id={id} ref={heading} tabIndex={-1}>
            {title}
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
                    onRequest();
                  }}
                >
                  {option} днів
                </button>
              ))}
            </div>
          )}
          {days && (
            <small>{spanLabel(days[0]!.firstDay, days.at(-1)!.firstDay)}</small>
          )}
          <StaffHelp label={title} text={help} />
        </div>
        {open ? (
          <ChartEntrance>{children(period)}</ChartEntrance>
        ) : (
          <ChartMask
            label={revealLabel}
            onReveal={() => {
              setOpen(true);
              heading.current?.focus({ preventScroll: true });
              onRequest();
            }}
          />
        )}
      </div>
    </section>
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
  const [catalog, setCatalog] = useState<DashboardPaymentResult["catalog"]>();
  const [snapshot, setSnapshot] = useState<DashboardPaymentData>();
  const [failure, setFailure] = useState<PaymentFailure>();
  const [loading, setLoading] = useState(false);
  const inFlight = useRef(false);
  async function load(retryCatalog = false) {
    if (
      inFlight.current ||
      (!retryCatalog && snapshot?.to === closedCalendarWindow(30).to)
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
    <>
      <DashboardReportCard
        title="Аналітика магазину"
        revealLabel="Переглянути аналітику магазину"
        help="Сеанси й інтерес до фасувань беремо з GA4 після згоди на аналітику. Куплені одиниці рахуємо за датою підтвердження оплати в магазині."
        onRequest={() => void load()}
      >
        {(period) => {
          const data = snapshot?.periods[period];
          return (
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
                    onClick={() => void load(true)}
                    disabled={loading}
                  >
                    Оновити перелік
                  </button>
                </StaffNotice>
              )}
            </>
          );
        }}
      </DashboardReportCard>
      <DashboardReportCard
        title="Підтверджені оплати"
        revealLabel="Переглянути підтверджені оплати"
        help="Враховуємо дату підтвердження й чинний статус оплати, зокрема для спірних та скасованих замовлень. Тестові замовлення й оплати зі статусом повернення виключено. Часткові або ручні повернення можуть бути відсутні у звіті."
        onRequest={() => void load()}
      >
        {(period) => (
          <PaymentDashboardReport
            period={period}
            snapshot={snapshot}
            loading={loading}
            failure={failure}
            onRetry={() => void load()}
          />
        )}
      </DashboardReportCard>
    </>
  );
}
