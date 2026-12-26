"use client";
import { useState, useEffect, useRef } from "react";
import { niceScale } from "@/domain/chart";
import { dateLabel, num } from "./report";
import { ComparisonTable, Change } from "./comparison";
import s from "./reports.module.css";
type Point = { day: string; earlier?: string; a: number; b: number };
export function DailyBars({
  points,
  labels,
  format,
  stacked = false,
}: {
  points: Point[];
  labels: [string, string];
  format: (n: number) => string;
  stacked?: boolean;
}) {
  const [selected, select] = useState<number>();
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (selected === undefined) return;
    const clear = () => select(undefined);
    function outside(e: PointerEvent) {
      if (!root.current?.contains(e.target as Node)) clear();
    }
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") clear();
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    window.addEventListener("scroll", clear, true);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
      window.removeEventListener("scroll", clear, true);
    };
  }, [selected]);
  const scale = niceScale(
    Math.max(...points.map((p) => (stacked ? p.a + p.b : Math.max(p.a, p.b)))),
  );
  const text = (p: Point) =>
    p.earlier
      ? dateLabel(p.earlier) +
        " · " +
        format(p.a) +
        " → " +
        dateLabel(p.day) +
        " · " +
        format(p.b)
      : dateLabel(p.day) +
        " · окремо " +
        format(p.a) +
        " · у наборах " +
        format(p.b);
  return (
    <div ref={root}>
      <div className={s.legend}>
        <span>{labels[0]}</span>
        <span>{labels[1]}</span>
      </div>
      <div className={s.chartScroll}>
        <div
          className={s.plot}
          style={{ minWidth: stacked ? points.length * 26 + 35 : undefined }}
        >
          <div className={s.axis}>
            {[...scale.values].reverse().map((v) => (
              <span key={v}>{num.format(v)}</span>
            ))}
          </div>
          <div className={s.bars} data-stack={stacked}>
            {scale.values.map((v) => (
              <i key={v} style={{ bottom: (v / scale.ceiling) * 100 + "%" }} />
            ))}
            {points.map((p, i) => (
              <button
                type="button"
                key={p.day}
                aria-label={text(p)}
                data-active={selected === i || undefined}
                onPointerEnter={(e) => {
                  if (e.pointerType === "mouse") select(i);
                }}
                onPointerLeave={(e) => {
                  if (
                    e.pointerType === "mouse" &&
                    !e.currentTarget.matches(":focus-visible")
                  )
                    select(undefined);
                }}
                onFocus={(e) => {
                  if (e.currentTarget.matches(":focus-visible")) select(i);
                }}
                onBlur={() => select(undefined)}
                onPointerUp={(e) => {
                  if (e.pointerType !== "mouse")
                    select((prev) => (prev === i ? undefined : i));
                }}
                onClick={(e) => {
                  if (e.detail === 0) select(i);
                }}
              >
                <i style={{ height: (p.a / scale.ceiling) * 100 + "%" }} />
                <i style={{ height: (p.b / scale.ceiling) * 100 + "%" }} />
                <small>
                  {p.day.slice(8)}
                  {!stacked && <span>.{p.day.slice(5, 7)}</span>}
                </small>
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className={s.readout}>
        {selected !== undefined && points[selected]
          ? text(points[selected]!)
          : "Виберіть день для деталей"}
      </div>
      <details>
        <summary>Значення за днями</summary>
        <ComparisonTable
          title="Значення за днями"
          first={stacked ? "Дата" : "Дати"}
          labels={labels}
          last={stacked ? "Разом" : "Зміна"}
        >
          {points.map((p) => (
            <tr key={p.day}>
              <th scope="row">
                {p.earlier && (
                  <>
                    <time dateTime={p.earlier}>{dateLabel(p.earlier)}</time>{" "}
                    →{" "}
                  </>
                )}
                <time dateTime={p.day}>{dateLabel(p.day)}</time>
              </th>
              <td>{format(p.a)}</td>
              <td>{format(p.b)}</td>
              <td>
                {stacked ? (
                  format(p.a + p.b)
                ) : (
                  <Change delta={p.b - p.a} format={format} />
                )}
              </td>
            </tr>
          ))}
        </ComparisonTable>
      </details>
    </div>
  );
}
