"use client";

import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import type {
  DashboardPaymentResult,
  DashboardPaymentData,
} from "@/app/(staff)/admin/analytics-actions";
import {
  calendarAxisLabels,
  chartHeight,
  niceScale,
  plotBox,
  spanLabel,
  tickLabel,
} from "@/domain/chart";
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

function PaymentsChart({
  series,
  measure,
}: {
  series: PaymentData["series"];
  measure: Measure;
}) {
  const sheet = useRef<HTMLDivElement>(null);
  const pattern = useId();
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<string | null>(null);

  useEffect(() => {
    const node = sheet.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.floor(entry.contentRect.width));
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const values = series.map((day) =>
    measure === "count" ? day.count : day.totalMinor / 100,
  );
  const scale = niceScale(Math.max(0, ...values));
  const plot = plotBox(width, chartHeight, scale.values);
  const pitch = (plot.right - plot.left) / series.length;
  const bar = Math.min(pitch * 0.68, 38);
  const x = (index: number) => plot.left + (index + 0.5) * pitch;
  const y = (value: number) =>
    plot.bottom - ((plot.bottom - plot.top) * value) / scale.ceiling;
  const labels = calendarAxisLabels(series, x, plot.right - plot.left);
  const selected = series.find((day) => day.firstDay === active);

  return (
    <>
      <div ref={sheet} className={styles.plot}>
        {width > 80 && (
          <>
            <svg width={width} height={chartHeight} aria-hidden="true">
              <defs>
                <pattern
                  id={pattern}
                  width="4"
                  height="4"
                  patternUnits="userSpaceOnUse"
                >
                  <path className={styles.texture} d="M0 3h4" />
                </pattern>
              </defs>
              {scale.values.map((value) => (
                <g key={value}>
                  <line
                    className={styles.axisLine}
                    x1={plot.left}
                    x2={plot.right}
                    y1={y(value)}
                    y2={y(value)}
                  />
                  <text
                    className={styles.axisText}
                    x={plot.left - 6}
                    y={y(value) + 4}
                    textAnchor="end"
                  >
                    {tickLabel(value)}
                  </text>
                </g>
              ))}
              {series.map((day, index) => {
                const top = y(values[index]!);
                const bounds = {
                  x: x(index) - bar / 2,
                  y: top,
                  width: bar,
                  height: plot.bottom - top,
                  rx: 2,
                };
                return (
                  <g key={day.firstDay} data-active={active === day.firstDay}>
                    <rect className={styles.column} {...bounds} />
                    <rect {...bounds} fill={`url(#${pattern})`} />
                  </g>
                );
              })}
              {labels.map((label) => (
                <text
                  key={label.index}
                  x={label.x}
                  y={plot.bottom + 20}
                  className={styles.axisText}
                  textAnchor="middle"
                >
                  {label.text}
                </text>
              ))}
            </svg>
            <div
              className={styles.targets}
              style={{
                insetInlineStart: plot.left,
                inlineSize: plot.right - plot.left,
                insetBlockStart: plot.top,
                blockSize: plot.bottom - plot.top,
              }}
            >
              {series.map((day) => (
                <button
                  key={day.firstDay}
                  type="button"
                  tabIndex={day.count ? undefined : -1}
                  aria-label={`${spanLabel(day.firstDay, day.firstDay)}: ${day.count} оплат, ${money(day.totalMinor)}`}
                  onPointerEnter={(event) => {
                    if (event.pointerType === "mouse") setActive(day.firstDay);
                  }}
                  onPointerLeave={(event) => {
                    if (event.currentTarget !== document.activeElement)
                      setActive(null);
                  }}
                  onFocus={() => setActive(day.firstDay)}
                  onBlur={() => setActive(null)}
                  onClick={() => setActive(day.firstDay)}
                  onKeyDown={(event) => {
                    if (event.key === "Escape") setActive(null);
                  }}
                />
              ))}
            </div>
          </>
        )}
      </div>
      <p role="status" className={styles.readout}>
        {selected &&
          `${spanLabel(selected.firstDay, selected.firstDay)} · ${selected.count} оплат · ${money(selected.totalMinor)}`}
      </p>
    </>
  );
}

function PaymentBreakdown({ data }: { data: PaymentData }) {
  const detailsId = useId();
  const [expanded, setExpanded] = useState(false);
  return (
    <div className={styles.breakdown}>
      <div className={styles.toolbar}>
        <h4>
          Джерело відоме для {number.format(data.known)} із{" "}
          {number.format(data.count)}
        </h4>
        {data.count > 0 && (
          <button
            className={styles.more}
            type="button"
            aria-label={expanded ? "Згорнути деталізацію" : "Більше про оплати"}
            title={expanded ? "Згорнути" : "Більше"}
            aria-expanded={expanded}
            aria-controls={detailsId}
            onClick={() => setExpanded(!expanded)}
          >
            <span aria-hidden="true">•••</span>
          </button>
        )}
      </div>
      <div className={styles.coverage} aria-hidden="true">
        {data.sources.map((row, index) => (
          <span
            key={row.source}
            data-unmarked={row.source === "unmarked"}
            style={
              {
                flexGrow: row.count,
                "--share-ink": `${68 - (index % 4) * 11}%`,
              } as CSSProperties
            }
          />
        ))}
      </div>
      {data.count > 0 && (
        <p className={styles.coverageNote}>
          З міткою: {number.format(data.known)} · Без мітки:{" "}
          {number.format(data.count - data.known)}
        </p>
      )}
      <div hidden={!expanded} id={detailsId} className={styles.details}>
        <div>
          <h4>За джерелами</h4>
          <dl>
            {data.sources.map((row) => (
              <div key={row.source}>
                <dt>
                  {row.source === "unmarked"
                    ? "Без мітки"
                    : seoStaffCopy.utm.channels[row.source]}
                </dt>
                <dd>
                  {number.format(row.count)} · {money(row.totalMinor)}
                </dd>
              </div>
            ))}
          </dl>
        </div>
        <div>
          <h4>За днями</h4>
          <dl>
            {data.series
              .filter((day) => day.count)
              .map((day) => (
                <div key={day.firstDay}>
                  <dt>{spanLabel(day.firstDay, day.firstDay)}</dt>
                  <dd>
                    {number.format(day.count)} · {money(day.totalMinor)}
                  </dd>
                </div>
              ))}
          </dl>
        </div>
      </div>
    </div>
  );
}

export function DashboardAnalytics({
  loadAction,
}: {
  loadAction: () => Promise<DashboardPaymentResult>;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [period, setPeriod] = useState<PaymentPeriod>(30);
  const [measure, setMeasure] = useState<Measure>("count");
  const [snapshot, setSnapshot] = useState<DashboardPaymentData>();
  const [failure, setFailure] = useState<keyof typeof problems>();
  const [loading, setLoading] = useState(false);
  const inFlight = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const data = loading ? undefined : snapshot?.periods[period];

  async function load() {
    if (inFlight.current || snapshot?.to === closedCalendarWindow(30).to)
      return;
    inFlight.current = true;
    setLoading(true);
    setFailure(undefined);
    try {
      const result = await loadAction();
      if ("error" in result && result.error) {
        setSnapshot(undefined);
        setFailure(result.error);
      } else {
        setSnapshot(result);
      }
    } catch {
      setSnapshot(undefined);
      setFailure("unavailable");
    } finally {
      setLoading(false);
      inFlight.current = false;
    }
  }

  return (
    <section className={styles.section} aria-labelledby={id}>
      <h2 id={id} ref={heading} tabIndex={-1}>
        Аналітика магазину
      </h2>
      <div className={styles.surface} data-open={open}>
        <div className={styles.toolbar}>
          <div className={styles.title}>
            <h3>Підтверджені оплати</h3>
            <div className={styles.reportControl} inert={!open}>
              <StaffHelp
                label="Як рахуються оплати"
                text="Період визначає дата підтвердження оплати. Скасовані та спірні замовлення враховуються, поки оплата підтверджена. Повернення, відображені у статусі оплати, і тестові замовлення виключено. Ручні чи часткові повернення можуть бути відсутні в цьому звіті."
              />
            </div>
          </div>
          <div
            className={styles.periods}
            role="group"
            aria-label="Період"
            inert={!open}
          >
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
        <div className={styles.viewport} aria-busy={loading || undefined}>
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
          ) : loading ? (
            <div className={styles.center}>
              <StaffBusy />
            </div>
          ) : failure ? (
            <div className={styles.center}>
              <StaffNotice message={problems[failure]}>
                {failure === "unavailable" && (
                  <button
                    className={styles.retry}
                    type="button"
                    onClick={() => void load()}
                  >
                    Спробувати ще раз
                  </button>
                )}
              </StaffNotice>
            </div>
          ) : data?.count ? (
            <>
              <div
                className={styles.measure}
                role="group"
                aria-label="Показник графіка"
              >
                <button
                  type="button"
                  aria-pressed={measure === "count"}
                  onClick={() => setMeasure("count")}
                >
                  Кількість
                </button>
                <button
                  type="button"
                  aria-pressed={measure === "totalMinor"}
                  onClick={() => setMeasure("totalMinor")}
                >
                  Сума, грн
                </button>
              </div>
              <PaymentsChart
                key={period}
                series={data.series}
                measure={measure}
              />
            </>
          ) : (
            data && (
              <div className={styles.center}>
                <p role="status">За цей період підтверджених оплат немає.</p>
              </div>
            )
          )}
        </div>
        <div className={styles.range}>
          {data && snapshot && (
            <>
              <p>
                {spanLabel(
                  data.series[0]!.firstDay,
                  data.series.at(-1)!.firstDay,
                )}{" "}
                включно, час Києва
              </p>
              <p>Знімок · {snapshotDate.format(snapshot.at)}</p>
            </>
          )}
        </div>
        <div className={styles.breakdownSlot}>
          {data && <PaymentBreakdown key={period} data={data} />}
        </div>
      </div>
    </section>
  );
}
