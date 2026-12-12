"use client";

import { useId, useRef, useState } from "react";
import type {
  ChannelReportData,
  ChannelReportResult,
} from "@/app/(staff)/admin/seo/actions";
import {
  analyticsPeriods,
  analyticsWindow,
  type AnalyticsPeriod,
  type AnalyticsWindow,
} from "@/domain/analytics-window";
import { spanLabel } from "@/domain/chart";
import type { ChannelMetric } from "@/domain/channel-chart";
import { seoStaffCopy, utmHelpSection } from "@/i18n/seo-staff-uk";
import { staffCopy } from "@/i18n/staff-uk";
import { AdminLink } from "../admin-link";
import { CatalogGroup } from "../catalog/catalog-group";
import { ChartReveal } from "../chart-reveal";
import { useChartHeight } from "../use-chart-height";
import { StaffBusy, StaffNotice } from "../staff-feedback";
import { ChannelBreakdown, ChannelChart } from "./channel-chart";
import styles from "./seo.module.css";

const copy = seoStaffCopy.utm;
const dateWithYear = new Intl.DateTimeFormat("uk-UA", {
  dateStyle: "short",
  timeZone: "Europe/Kyiv",
});
function rangeLabel({ firstDay, lastDay }: AnalyticsWindow) {
  if (firstDay.slice(0, 4) === lastDay.slice(0, 4))
    return spanLabel(firstDay, lastDay);
  const format = (day: string) =>
    dateWithYear.format(new Date(day + "T12:00:00Z"));
  return format(firstDay) + " – " + format(lastDay);
}
const metricLabels = {
  orders: copy.chartOrders,
  paid: copy.chartPaid,
} as const;
const metricOptions = ["orders", "paid"] as const;
const failures = {
  session: staffCopy.dashboard.trend.sessionLost,
  index: copy.indexRequired,
  invalid: copy.unavailable,
  unavailable: copy.unavailable,
} as const;

export function ChannelReport({
  initialWindow,
  loadAction,
}: {
  initialWindow: AnalyticsWindow;
  loadAction: (period: AnalyticsPeriod) => Promise<ChannelReportResult>;
}) {
  const [periodWindow, setWindow] = useState(initialWindow);
  const [metric, setMetric] = useState<ChannelMetric>("orders");
  const [opened, setOpened] = useState(false);
  const [busy, setBusy] = useState(false);
  const reportHeight = useChartHeight(busy);
  const [failure, setFailure] = useState<keyof typeof failures | null>(null);
  const [loaded, setLoaded] = useState<
    Partial<Record<AnalyticsPeriod, ChannelReportData>>
  >({});
  const activePeriod = useRef<HTMLButtonElement>(null);
  const inFlight = useRef(false);
  const metricName = useId();
  const period = periodWindow.period;
  const cached = loaded[period];
  const data = cached?.window.from === periodWindow.from ? cached : undefined;

  async function load(next: AnalyticsWindow) {
    if (inFlight.current) return;
    setWindow(next);
    setFailure(null);
    if (loaded[next.period]?.window.from === next.from) return;
    inFlight.current = true;
    setBusy(true);
    try {
      const response = await loadAction(next.period);
      if ("error" in response) {
        setFailure(response.error);
      } else {
        setLoaded((current) => ({ ...current, [next.period]: response }));
        setWindow(response.window);
      }
    } catch {
      setFailure("unavailable");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  function selectPeriod(next: AnalyticsPeriod) {
    if (inFlight.current) return;
    const nextWindow = analyticsWindow(next);
    if (next === period && nextWindow.from === periodWindow.from && !failure)
      return;
    const url = new URL(location.href);
    url.searchParams.set("period", next);
    history.replaceState(null, "", url);
    if (opened) void load(nextWindow);
    else setWindow(nextWindow);
  }

  function openReport() {
    activePeriod.current?.focus({ preventScroll: true });
    setOpened(true);
    void load(analyticsWindow(period));
  }

  let overlay;
  if (!opened) {
    overlay = <ChartReveal label={copy.revealReport} onReveal={openReport} />;
  } else if (busy) {
    overlay = <StaffBusy />;
  } else if (failure) {
    overlay = (
      <StaffNotice
        message={failures[failure]}
        guidance={failure === "index" ? "technical" : undefined}
      >
        {failure !== "session" && (
          <button
            type="button"
            className={styles.chartRetry}
            onClick={openReport}
          >
            {copy.retry}
          </button>
        )}
      </StaffNotice>
    );
  } else if (data && !data.rows.length) {
    overlay = (
      <div className={styles.chartEmpty}>
        <p role="status">{copy.empty}</p>
        <p>
          {copy.emptyPrompt}{" "}
          <AdminLink
            href={
              "/admin/settings/help?section=" +
              utmHelpSection +
              "#help-" +
              utmHelpSection
            }
            target="_blank"
            rel="noopener noreferrer"
          >
            {copy.guide}
          </AdminLink>
          .
        </p>
      </div>
    );
  }

  return (
    <CatalogGroup
      title={copy.conversions}
      help={copy.chartHelpText}
      tools={
        <div
          className={styles.metricSwitch}
          role="radiogroup"
          aria-label={copy.chartMetric}
        >
          {metricOptions.map((option) => (
            <label key={option}>
              <input
                type="radio"
                name={metricName}
                checked={metric === option}
                onChange={() => setMetric(option)}
              />
              <span>{metricLabels[option]}</span>
            </label>
          ))}
        </div>
      }
    >
      <div className={styles.channelBody} ref={reportHeight} aria-busy={busy}>
        <div className={styles.channelControls}>
          <div
            className={styles.periodTabs}
            role="group"
            aria-label={copy.periodLabel}
          >
            {analyticsPeriods.map((option) => (
              <button
                key={option}
                type="button"
                ref={period === option ? activePeriod : undefined}
                aria-pressed={period === option}
                aria-disabled={busy || undefined}
                onClick={() => selectPeriod(option)}
              >
                {copy.periods[option]}
              </button>
            ))}
          </div>
          <p className={styles.chartRange}>{rangeLabel(periodWindow)}</p>
        </div>
        <ChannelChart
          windowStart={periodWindow.from}
          rows={data?.rows ?? []}
          metric={metric}
          overlay={overlay}
        />
        {!!data?.rows.length && (
          <ChannelBreakdown
            rows={data.rows}
            orders={data.orders}
            revenue={data.revenue}
          />
        )}
      </div>
    </CatalogGroup>
  );
}
