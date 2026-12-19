"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  visitShares,
  type VisitChoice,
  type VisitCounts,
} from "@/domain/consent-visits";
import { cookieSlice, fullTurn } from "@/domain/cookie-chart";
import { seoStaffCopy } from "@/i18n/seo-staff-uk";
import styles from "./cookie-chart.module.css";

const copy = seoStaffCopy.cookies;
const number = new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 1 });
function Cookie({
  counts,
  active,
  select,
}: {
  counts: VisitCounts;
  active?: VisitChoice;
  select: (choice?: VisitChoice) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const id = useId();
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = host.current!;
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const { total, rows } = visitShares(counts);
  const rx = Math.min(162, width * 0.41);
  const ry = rx * 0.62;
  const depth = Math.round(rx * 0.12);
  const height = 2 * ry + depth + 56;
  const pieces = rows
    .filter((row) => row.count)
    .map(({ key, count }, index, visible) => {
      const before = visible
        .slice(0, index)
        .reduce((sum, row) => sum + row.count, 0);
      const start = -Math.PI * 0.63 + fullTurn * (before / total);
      const angle = fullTurn * (count / total);
      const mid = start + angle / 2;
      const {
        top: path,
        cuts,
        walls,
      } = cookieSlice(rx, ry, depth, start, angle);
      const shift = active === key && count !== total ? 8 : 0;
      return {
        key,
        path,
        cuts,
        walls,
        dx: Math.cos(mid) * shift,
        dy: Math.sin(mid) * shift * 0.62 - (active === key ? 7 : 0),
      };
    });
  return (
    <div ref={host} className={styles.dish} aria-hidden="true">
      {width > 0 && total > 0 && (
        <svg width={width} height={height}>
          <defs>
            <pattern
              id={id + "chips"}
              width="53"
              height="37"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(-12)"
            >
              <path
                d="M6 8 q3 -5 8 -1 l-1 5 q-7 3 -7 -4 M30 26 q6 -7 10 0 l-2 4 q-9 2 -8 -4"
                fill="var(--ink)"
                opacity=".82"
              />
              <ellipse
                cx="36"
                cy="8"
                rx="2.8"
                ry="2"
                fill="var(--accent-ink)"
              />
              <path d="M8 8l4 -1M33 26l3 -2" stroke="var(--gold)" />
            </pattern>
            <pattern
              id={id + "crumbs"}
              width="19"
              height="17"
              patternUnits="userSpaceOnUse"
            >
              <circle
                cx="3"
                cy="2"
                r="1"
                fill="var(--accent-ink)"
                opacity=".35"
              />
              <ellipse
                cx="14"
                cy="11"
                rx="1.6"
                ry="1"
                fill="var(--card)"
                opacity=".46"
              />
            </pattern>
            <pattern
              id={id + "lines"}
              width="10"
              height="10"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(32)"
            >
              <path
                d="M0 0V10"
                stroke="var(--accent-ink)"
                opacity=".38"
                strokeWidth="3"
              />
            </pattern>
          </defs>
          <g transform={`translate(${width / 2} ${ry + 28})`}>
            <ellipse
              cy={depth + 6}
              rx={rx * 1.16}
              ry={ry * 1.13}
              fill="var(--border)"
            />
            <ellipse
              cy={depth}
              rx={rx * 1.16}
              ry={ry * 1.13}
              stroke="var(--border)"
              fill="var(--paper)"
            />
            <ellipse
              cy={depth}
              rx={rx * 1.09}
              ry={ry * 1.06}
              stroke="var(--border)"
              fill="var(--surface)"
            />
            {(["cuts", "walls", "top"] as const).map((layer) => (
              <g key={layer} pointerEvents="none">
                {pieces.map(({ key, path, cuts, walls, dx, dy }) => (
                  <g
                    className={styles.piece}
                    key={key}
                    data-choice={key}
                    data-active={active === key || undefined}
                    style={{ transform: `translate(${dx}px,${dy}px)` }}
                  >
                    {layer === "top" ? (
                      <>
                        <path
                          d={path}
                          className={styles.face}
                          stroke="var(--accent-ink)"
                          strokeLinejoin="round"
                        />
                        <g pointerEvents="none">
                          <path d={path} fill={`url(#${id}crumbs)`} />
                          <path
                            d={path}
                            transform="scale(.93)"
                            fill="var(--card)"
                            opacity=".15"
                            stroke="var(--accent-ink)"
                            strokeDasharray="2 4"
                          />
                          {(key === "accepted" || key === "partial") && (
                            <path
                              d={path}
                              fill={`url(#${id}${key === "accepted" ? "chips" : "lines"})`}
                            />
                          )}
                        </g>
                      </>
                    ) : (
                      (layer === "cuts" ? cuts : walls).map((side, i) => (
                        <path
                          key={i}
                          d={side}
                          fill={
                            layer === "cuts"
                              ? "var(--accent-ink)"
                              : "var(--edge)"
                          }
                          stroke="var(--accent-ink)"
                          strokeWidth=".8"
                          strokeLinejoin="round"
                        />
                      ))
                    )}
                  </g>
                ))}
              </g>
            ))}
            {pieces.map(({ key, path, walls }) => (
              <path
                key={key}
                d={[path, ...walls].join(" ")}
                fill="transparent"
                className={styles.hit}
                onPointerEnter={(e) => {
                  if (e.pointerType === "mouse") select(key);
                }}
                onPointerLeave={(e) => {
                  if (e.pointerType === "mouse") select();
                }}
                onPointerUp={(e) => {
                  if (e.pointerType !== "mouse")
                    select(active === key ? undefined : key);
                }}
              />
            ))}
          </g>
        </svg>
      )}
    </div>
  );
}

export function CookieChart({ counts }: { counts: VisitCounts }) {
  const [active, select] = useState<VisitChoice>();
  const root = useRef<HTMLDivElement>(null);
  const { total, rows } = visitShares(counts);
  useEffect(() => {
    if (!active) return;
    function clear() {
      select(undefined);
    }
    function outside(e: PointerEvent) {
      if (!root.current?.contains(e.target as Node)) clear();
    }
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") clear();
    }
    document.addEventListener("keydown", escape);
    document.addEventListener("pointerdown", outside);
    window.addEventListener("scroll", clear, true);
    return () => {
      document.removeEventListener("keydown", escape);
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("scroll", clear, true);
    };
  }, [active]);
  return (
    <div className={styles.chart} ref={root}>
      <Cookie counts={counts} active={active} select={select} />
      <div>
        <div className={styles.total}>
          Усього візитів <strong>{number.format(total)}</strong>
        </div>
        <ul>
          {rows.map(({ key, count, percent }) => (
            <li key={key}>
              <button
                type="button"
                data-choice={key}
                data-active={active === key || undefined}
                aria-pressed={active === key}
                onFocus={(e) => {
                  if (e.currentTarget.matches(":focus-visible")) select(key);
                }}
                onBlur={() => select(undefined)}
                onPointerEnter={(e) => {
                  if (e.pointerType === "mouse") select(key);
                }}
                onPointerLeave={(e) => {
                  if (e.pointerType === "mouse") select(undefined);
                }}
                onClick={() => select(active === key ? undefined : key)}
              >
                <i aria-hidden="true" />
                <span>{copy.labels[key]}</span>
                <b>{number.format(count)}</b>
                <strong>
                  {count && !percent ? "<0,1" : number.format(percent)}%
                </strong>
              </button>
            </li>
          ))}
        </ul>
        <p aria-live="polite">
          {active
            ? copy.descriptions[active]
            : "Виберіть сегмент або рядок для пояснення."}
        </p>
      </div>
    </div>
  );
}
