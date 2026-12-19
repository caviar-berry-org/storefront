"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import styles from "./dashboard-analytics.module.css";

export type MetricStrip = {
  key: string;
  label: string;
  count: string;
  width: number | null;
  detail?: ReactNode;
};

export const metricPercent = new Intl.NumberFormat("uk-UA", {
  style: "percent",
  maximumFractionDigits: 1,
});

export function MetricStrips({
  name,
  bars,
  variant,
}: {
  name: string;
  bars: MetricStrip[];
  variant?: "coverage" | "source";
}) {
  const [active, setActive] = useState<string>();
  const tipId = useId();
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!active) return;
    function dismiss(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setActive(undefined);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") setActive(undefined);
    }
    const clear = () => setActive(undefined);
    window.addEventListener("scroll", clear, true);
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("scroll", clear, true);
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [active]);

  return (
    <div className={styles.strips} data-variant={variant} ref={root}>
      {bars.map(({ key, label, count, width, detail }) => (
        <div className={styles.strip} key={key}>
          <button
            type="button"
            aria-label={name + " · " + label + " · " + count}
            aria-describedby={active === key ? tipId : undefined}
            data-active={active === key || undefined}
            onPointerEnter={(event) => {
              if (event.pointerType === "mouse") setActive(key);
            }}
            onPointerLeave={(event) => {
              if (
                event.pointerType === "mouse" &&
                !event.currentTarget.matches(":focus-visible")
              )
                setActive(undefined);
            }}
            onFocus={(event) => {
              if (event.currentTarget.matches(":focus-visible")) setActive(key);
            }}
            onBlur={() => setActive(undefined)}
            onPointerUp={(event) => {
              if (event.pointerType === "touch" || event.pointerType === "pen")
                setActive((current) => (current === key ? undefined : key));
            }}
            onClick={(event) => {
              if (event.detail === 0) setActive(key);
            }}
          >
            {variant === "source" && <strong>{name}</strong>}
            <span
              className={styles.track}
              data-missing={width === null || undefined}
              aria-hidden="true"
            >
              <i
                className={styles.bar}
                data-kind={key}
                style={{ width: (width ?? 0) + "%" }}
              />
            </span>
            {variant !== "coverage" && <b>{count}</b>}
          </button>
          {active === key && (
            <div id={tipId} role="tooltip" className={styles.packTip}>
              <strong>
                {width === null && !variant ? label : label + " · " + count}
              </strong>
              {width === null && !variant ? (
                <span>Дані недоступні</span>
              ) : (
                detail
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
