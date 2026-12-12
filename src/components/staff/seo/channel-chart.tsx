"use client";

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { ChannelShare } from "@/domain/analytics-window";
import { channelChartModel, type ChannelMetric } from "@/domain/channel-chart";
import { compactChartHeight } from "@/domain/chart";
import { formatMoney } from "@/lib/format-money";
import { seoStaffCopy } from "@/i18n/seo-staff-uk";
import styles from "./seo.module.css";

const copy = seoStaffCopy.utm;
const number = new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 2 });

const channelName = (source: string) =>
  copy.channels[source as keyof typeof copy.channels] ?? source;

const rowShare = (share: number) => number.format(share) + "%";
const plural = new Intl.PluralRules("uk-UA");
function orderCount(count: number) {
  return (
    number.format(count) +
    (plural.select(count) === "many" ? " замовлень" : " замовлення")
  );
}

function ChannelReadout({
  row,
  center,
  top,
  frameWidth,
  barWidth,
}: {
  row: ChannelShare;
  center: number;
  top: number;
  frameWidth: number;
  barWidth: number;
}) {
  const width = Math.min(236, frameWidth - 16);
  const roomRight = frameWidth - center;
  const gap = barWidth / 2 + 12;
  const beside = roomRight > center ? center + gap : center - width - gap;
  const narrow = frameWidth < 440;
  const start = narrow ? center - width / 2 : beside;
  const left = Math.max(8, Math.min(frameWidth - width - 8, start));

  return (
    <div
      className={styles.chartReadout}
      style={{ left, top: narrow ? Math.min(top, 48) : top, width }}
      aria-hidden="true"
    >
      <p>{channelName(row.source)}</p>
      <dl>
        <div>
          <dt>{copy.orders}</dt>
          <dd>{number.format(row.count)}</dd>
        </div>
        <div>
          <dt>{copy.markedShare}</dt>
          <dd>{rowShare(row.share)}</dd>
        </div>
        <div>
          <dt>{copy.revenue}</dt>
          <dd>{formatMoney(row.total, "ua")}</dd>
        </div>
      </dl>
    </div>
  );
}

export function ChannelChart({
  windowStart,
  rows,
  metric,
  overlay,
}: {
  windowStart: number;
  rows: readonly ChannelShare[];
  metric: ChannelMetric;
  overlay?: ReactNode;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const patternId = useId();
  const [width, setWidth] = useState(0);
  const [activeWindow, setActiveWindow] = useState(windowStart);
  const [scrollLeft, setScrollLeft] = useState(0);
  const [hover, setHover] = useState<string | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  if (activeWindow !== windowStart) {
    setActiveWindow(windowStart);
    setScrollLeft(0);
    setHover(null);
    setFocus(null);
    setPinned(null);
  }
  const active = hover ?? focus ?? pinned;
  const showingOrders = metric === "orders";

  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (active === null) return;
    function dismiss() {
      setHover(null);
      setFocus(null);
      setPinned(null);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") dismiss();
    }
    function onOutsidePress(event: PointerEvent) {
      if (
        event.target instanceof Node &&
        !frame.current?.contains(event.target)
      )
        dismiss();
    }
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onOutsidePress);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onOutsidePress);
    };
  }, [active]);

  const model = useMemo(
    () => (width ? channelChartModel(rows, width, metric) : null),
    [rows, width, metric],
  );
  const selected = model?.columns.find(({ row }) => row.source === active);
  const center = selected ? selected.center - scrollLeft : 0;

  return (
    <figure className={styles.chart} aria-label={copy.conversions}>
      <div
        ref={frame}
        className={styles.chartFrame}
        onPointerLeave={() => setHover(null)}
      >
        <div
          key={windowStart}
          className={styles.chartScroll}
          data-covered={Boolean(overlay) || undefined}
          inert={!!overlay}
          style={{ minHeight: compactChartHeight }}
          onScroll={(event) => {
            setScrollLeft(event.currentTarget.scrollLeft);
            setHover(null);
            setPinned(null);
          }}
        >
          {model && (
            <div className={styles.chartCanvas} style={{ width: model.width }}>
              <svg
                width={model.width}
                height={model.height}
                viewBox={"0 0 " + model.width + " " + model.height}
                className={styles.chartSvg}
                aria-hidden="true"
              >
                <defs>
                  <pattern
                    id={patternId}
                    patternUnits="userSpaceOnUse"
                    width="8"
                    height="8"
                  >
                    <path d="M0 7.5H8" className={styles.chartEtch} />
                  </pattern>
                </defs>
                {model.ticks.map((tick) => (
                  <g key={tick.value}>
                    <line
                      x1={model.plot.left - 6}
                      x2={model.plot.right}
                      y1={tick.y}
                      y2={tick.y}
                      className={
                        tick.value === 0 ? styles.chartBase : styles.chartGrid
                      }
                    />
                    <text
                      x={model.plot.left - 10}
                      y={tick.y + 4}
                      className={styles.chartTick}
                      textAnchor="end"
                    >
                      {tick.label}
                    </text>
                  </g>
                ))}
                <g key={metric} className={styles.chartMarks}>
                  {model.columns.map(
                    ({ row, center, x, y, width, height, intensity }) => (
                      <g
                        key={row.source}
                        data-active={active === row.source || undefined}
                        data-focused={focus === row.source || undefined}
                      >
                        {height > 0 && (
                          <g className={styles.chartBar}>
                            <rect
                              x={x}
                              y={y}
                              width={width}
                              height={height}
                              rx={5}
                              className={styles.chartPipe}
                              fillOpacity={0.28 + intensity * 0.72}
                            />
                            <rect
                              x={x}
                              y={y}
                              width={width}
                              height={height}
                              rx={5}
                              fill={"url(#" + patternId + ")"}
                            />
                          </g>
                        )}
                        <text
                          x={center}
                          y={y - 8}
                          className={styles.chartValue}
                          textAnchor="middle"
                        >
                          {number.format(
                            showingOrders ? row.count : row.total / 100,
                          )}
                        </text>
                        <text
                          x={center}
                          y={model.plot.bottom + 18}
                          className={styles.chartLabel}
                          textAnchor="middle"
                        >
                          {channelName(row.source)}
                        </text>
                        {showingOrders && (
                          <text
                            x={center}
                            y={model.plot.bottom + 34}
                            className={styles.chartShare}
                            textAnchor="middle"
                          >
                            {rowShare(row.share)}
                          </text>
                        )}
                      </g>
                    ),
                  )}
                </g>
              </svg>
              {!model.empty &&
                model.columns.map((column) => {
                  const { row } = column;
                  const hitWidth = Math.max(40, column.width);
                  const hitTop = Math.min(column.y, model.plot.bottom - 24);
                  return (
                    <button
                      key={row.source}
                      type="button"
                      className={styles.chartHit}
                      style={{
                        left: column.center - hitWidth / 2,
                        top: hitTop,
                        width: hitWidth,
                        height: model.plot.bottom + 22 - hitTop,
                      }}
                      aria-label={[
                        channelName(row.source),
                        copy.orders + " " + number.format(row.count),
                        copy.markedShare + " " + rowShare(row.share),
                        copy.revenue + " " + formatMoney(row.total, "ua"),
                      ].join(", ")}
                      onPointerEnter={(event) => {
                        if (event.pointerType === "mouse") {
                          setPinned(null);
                          setFocus(null);
                          setHover(row.source);
                        }
                      }}
                      onPointerLeave={(event) => {
                        if (event.pointerType === "mouse") setHover(null);
                      }}
                      onFocus={(event) => {
                        if (event.currentTarget.matches(":focus-visible")) {
                          setHover(null);
                          setPinned(null);
                          setFocus(row.source);
                        }
                      }}
                      onBlur={() => setFocus(null)}
                      onPointerUp={(event) => {
                        if (
                          event.pointerType === "touch" ||
                          event.pointerType === "pen"
                        ) {
                          setPinned((current) =>
                            current === row.source ? null : row.source,
                          );
                        }
                      }}
                      onClick={(event) => {
                        if (event.detail === 0) setFocus(row.source);
                      }}
                    />
                  );
                })}
            </div>
          )}
        </div>
        {model && selected && center > 0 && center < width && (
          <ChannelReadout
            key={selected.row.source}
            row={selected.row}
            center={center}
            frameWidth={width}
            barWidth={selected.width}
            top={Math.max(8, Math.min(selected.y + 6, model.plot.bottom - 102))}
          />
        )}
        {overlay && <div className={styles.chartOverlay}>{overlay}</div>}
        {!overlay && rows.length > 0 && model?.empty && (
          <div className={styles.chartOverlay}>
            <p className={styles.range} role="status">
              {copy.chartNoPaid}
            </p>
          </div>
        )}
      </div>
    </figure>
  );
}

export function ChannelBreakdown({
  rows,
  orders,
  revenue,
}: {
  rows: readonly ChannelShare[];
  orders: number;
  revenue: number;
}) {
  return (
    <ol className={styles.breakdown}>
      {rows.map((row) => (
        <li key={row.source} data-source={row.source}>
          <span className={styles.breakdownName}>
            {channelName(row.source)}
          </span>
          <span className={styles.breakdownCount}>{orderCount(row.count)}</span>
          <span className={styles.breakdownShare}>{rowShare(row.share)}</span>
          <span className={styles.breakdownRevenue}>
            {formatMoney(row.total, "ua")}
          </span>
        </li>
      ))}
      <li className={styles.breakdownTotal}>
        <span className={styles.breakdownName}>{copy.totalLabel}</span>
        <span className={styles.breakdownCount}>{orderCount(orders)}</span>
        <span className={styles.breakdownShare}>100%</span>
        <span className={styles.breakdownRevenue}>
          {formatMoney(revenue, "ua")}
        </span>
      </li>
    </ol>
  );
}
