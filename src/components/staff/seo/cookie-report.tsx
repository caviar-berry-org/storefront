"use client";

import { useRef, useState } from "react";
import type { queryConsentReport } from "@/app/(staff)/admin/seo/actions";
import { kyivDay } from "@/domain/analytics-window";
import { spanLabel } from "@/domain/chart";
import {
  visitShares,
  visitPeriods,
  type VisitPeriod as Period,
} from "@/domain/consent-visits";
import { staffCopy } from "@/i18n/staff-uk";
import { seoStaffCopy as copy } from "@/i18n/seo-staff-uk";
import { CatalogGroup } from "../catalog/catalog-group";
import { ChartReveal } from "../chart-reveal";
import { StaffBusy, StaffNotice } from "../staff-feedback";
import { useChartHeight } from "../use-chart-height";
import { CookieChart } from "./cookie-chart";
import styles from "./seo.module.css";

function range(first: string, last: string) {
  if (first.slice(0, 4) === last.slice(0, 4))
    return spanLabel(first, last) + " " + last.slice(0, 4);
  return [first, last]
    .map((day) => day.split("-").reverse().join("."))
    .join(" – ");
}

type Result = Awaited<ReturnType<typeof queryConsentReport>>;
export function CookieReport({
  loadAction,
}: {
  loadAction: typeof queryConsentReport;
}) {
  const [period, setPeriod] = useState<Period>("week");
  const [opened, setOpened] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result>();
  const active = useRef<HTMLButtonElement>(null);
  const data = result?.data;
  const counts = data?.totals[period];
  const loading = useRef(false);
  const height = useChartHeight(busy);
  async function load(next: Period, now?: number) {
    if (loading.current) return;
    setPeriod(next);
    setOpened(true);
    if (
      now !== undefined &&
      data &&
      data.today === kyivDay(now) &&
      now - result.at < 300000
    )
      return;
    loading.current = true;
    setBusy(true);
    setResult(undefined);
    try {
      const response = await loadAction();
      setResult(response);
    } catch {
      setResult({ error: "unavailable" });
    } finally {
      setBusy(false);
      loading.current = false;
    }
  }
  function reveal() {
    active.current?.focus({ preventScroll: true });
    void load(period);
  }
  return (
    <CatalogGroup title={copy.cookies.chart} help={copy.cookies.help}>
      <div ref={height} className={styles.channelBody} aria-busy={busy}>
        <div className={styles.channelControls}>
          <div
            role="group"
            aria-label={copy.utm.periodLabel}
            className={styles.periodTabs}
          >
            {visitPeriods.map((value) => (
              <button
                type="button"
                key={value}
                ref={value === period ? active : undefined}
                aria-pressed={value === period}
                aria-disabled={busy || undefined}
                onClick={() =>
                  opened ? void load(value, Date.now()) : setPeriod(value)
                }
              >
                {copy.cookies.periods[value]}
              </button>
            ))}
          </div>
          {data && (
            <span className={styles.chartRange}>
              {range(data.starts[period], data.today)} · Київ, до сьогодні
              включно
            </span>
          )}
        </div>
        <div className={styles.cookiePlot}>
          {!opened ? (
            <ChartReveal label={copy.cookies.reveal} onReveal={reveal} />
          ) : busy ? (
            <StaffBusy />
          ) : counts ? (
            visitShares(counts).total ? (
              <CookieChart key={period} counts={counts} />
            ) : (
              <p role="status">
                За цей період ще немає даних про вибір cookie.
              </p>
            )
          ) : (
            <StaffNotice
              message={
                result?.error === "session"
                  ? staffCopy.dashboard.trend.sessionLost
                  : "Дані про вибір cookie тимчасово недоступні."
              }
            >
              {result?.error !== "session" && (
                <button
                  type="button"
                  className={styles.chartRetry}
                  onClick={reveal}
                >
                  {copy.utm.retry}
                </button>
              )}
            </StaffNotice>
          )}
        </div>
      </div>
    </CatalogGroup>
  );
}
