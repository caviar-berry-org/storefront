"use client";
import { useEffect, useRef, useState, useId } from "react";
import {
  calendarAxisLabels,
  compactChartHeight,
  niceScale,
  plotBox,
  spanLabel,
  tickLabel,
  smoothPath,
  type Point,
} from "@/domain/chart";
import styles from "./dashboard-analytics.module.css";

export type SeriesDay = {
  firstDay: string;
  from: number;
  value: number | null;
  detail: string;
};
export function AnalyticsSeries({
  days,
  line = false,
  label,
}: {
  days: SeriesDay[];
  line?: boolean;
  label: string;
}) {
  const node = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);
  const [bounds, setBounds] = useState({ left: 0, width: 0 });
  const [tabStop, setTabStop] = useState(0);
  const pattern = useId();
  useEffect(() => {
    const target = node.current;
    if (!target) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.floor(entry.contentRect.width));
      if (viewport.current)
        setBounds({
          left: viewport.current.scrollLeft,
          width: viewport.current.clientWidth,
        });
    });
    observer.observe(target);
    return () => observer.disconnect();
  }, []);
  const height = compactChartHeight;
  const scale = niceScale(Math.max(0, ...days.map((day) => day.value ?? 0)));
  const box = plotBox(width, height, scale.values);
  const span = box.right - box.left;
  const endpointsOnEdges = line && days.length > 1;
  const pitch = span / Math.max(1, days.length - (endpointsOnEdges ? 1 : 0));
  const x = (i: number) =>
    box.left + (i + (endpointsOnEdges ? 0 : 0.5)) * pitch;
  const y = (v: number) =>
    box.bottom - ((box.bottom - box.top) * v) / scale.ceiling;
  const paths: Point[][] = [];
  days.forEach((day, i) => {
    if (day.value === null) return;
    if (!i || days[i - 1]?.value == null) paths.push([]);
    paths.at(-1)!.push({ x: x(i), y: y(day.value) });
  });
  const selected = active === null ? undefined : days[active];
  const anchor = active === null ? 0 : x(active);
  const leftBound = bounds.left;
  const rightBound = leftBound + (bounds.width || width);
  return (
    <div
      className={styles.scroll}
      ref={viewport}
      onScroll={(event) =>
        setBounds({
          left: event.currentTarget.scrollLeft,
          width: event.currentTarget.clientWidth,
        })
      }
    >
      <div
        ref={node}
        className={styles.series}
        style={{ minWidth: days.length * 24 + 54 }}
      >
        {width > 0 && (
          <>
            <svg width={width} height={height} role="img" aria-label={label}>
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
              {scale.values.map((v) => (
                <g key={v}>
                  <line
                    className={styles.axisLine}
                    x1={box.left}
                    x2={box.right}
                    y1={y(v)}
                    y2={y(v)}
                  />
                  <text
                    className={styles.axisText}
                    x={box.left - 6}
                    y={y(v) + 4}
                    textAnchor="end"
                  >
                    {tickLabel(v)}
                  </text>
                </g>
              ))}
              {calendarAxisLabels(days, x, span).map((t) => (
                <text
                  key={t.index}
                  className={styles.axisText}
                  x={t.x}
                  y={box.bottom + 18}
                  textAnchor={
                    endpointsOnEdges && t.index === 0
                      ? "start"
                      : endpointsOnEdges && t.index === days.length - 1
                        ? "end"
                        : "middle"
                  }
                >
                  {t.text}
                </text>
              ))}
              {line
                ? paths.map((path) => (
                    <g key={path[0]!.x}>
                      <path
                        d={
                          smoothPath(path) +
                          " L" +
                          path.at(-1)!.x +
                          " " +
                          box.bottom +
                          " L" +
                          path[0]!.x +
                          " " +
                          box.bottom +
                          " Z"
                        }
                        fill="var(--gold)"
                        opacity=".12"
                      />
                      <path
                        d={smoothPath(path)}
                        fill="none"
                        stroke="var(--accent-ink)"
                        strokeWidth="2.2"
                      />
                      {path.map((p) => (
                        <circle
                          key={p.x}
                          cx={p.x}
                          cy={p.y}
                          r={active !== null && x(active) === p.x ? 4.5 : 3}
                          fill="var(--gold)"
                        />
                      ))}
                    </g>
                  ))
                : days.map((day, i) => {
                    const bar = Math.min(36, pitch * 0.65),
                      top = y(day.value ?? 0);
                    const bounds = {
                      x: x(i) - bar / 2,
                      y: top,
                      width: bar,
                      height: box.bottom - top,
                      rx: 2,
                    };
                    return (
                      <g key={day.firstDay} data-active={i === active}>
                        <rect {...bounds} className={styles.column} />
                        <rect {...bounds} fill={`url(#${pattern})`} />
                      </g>
                    );
                  })}
            </svg>
            <div
              className={styles.targets}
              data-endpoints-on-edges={endpointsOnEdges || undefined}
              style={{
                left: box.left,
                width: span,
                top: box.top,
                height: box.bottom - box.top,
              }}
            >
              {days.map((day, i) => (
                <button
                  key={day.firstDay}
                  type="button"
                  aria-label={
                    spanLabel(day.firstDay, day.firstDay) + " · " + day.detail
                  }
                  onPointerEnter={(e) => {
                    if (e.pointerType === "mouse") setActive(i);
                  }}
                  onPointerLeave={(e) => {
                    if (e.currentTarget !== document.activeElement)
                      setActive(null);
                  }}
                  tabIndex={i === Math.min(tabStop, days.length - 1) ? 0 : -1}
                  onFocus={() => {
                    setTabStop(i);
                    setActive(i);
                  }}
                  onBlur={() => setActive(null)}
                  onClick={() => setActive(i)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setActive(null);
                    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                      e.preventDefault();
                      const next =
                        e.key === "ArrowRight"
                          ? e.currentTarget.nextElementSibling
                          : e.currentTarget.previousElementSibling;
                      if (next instanceof HTMLButtonElement) next.focus();
                    }
                  }}
                />
              ))}
            </div>
          </>
        )}
        {selected && (
          <div
            className={styles.tip}
            aria-hidden="true"
            style={{
              left: Math.max(
                leftBound + 4,
                Math.min(anchor + 10, rightBound - 174),
              ),
              top: Math.min(
                height - 62,
                Math.max(4, y(selected.value ?? 0) - 46),
              ),
            }}
          >
            <strong>{spanLabel(selected.firstDay, selected.firstDay)}</strong>
            <span>{selected.detail}</span>
          </div>
        )}
      </div>
    </div>
  );
}
