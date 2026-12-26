"use client";
import { useState, type ReactNode } from "react";
import type { ReportError, Result } from "@/lib/server/reports/query";
import { ChartMask, ChartEntrance } from "../chart-reveal";
import { StaffBusy, StaffNotice } from "../staff-feedback";
import { StaffIcon } from "../staff-icon";
import { StaffHelp } from "../staff-help";
import { useChartHeight } from "../use-chart-height";
import a from "../dashboard-analytics.module.css";
import c from "../catalog/catalog.module.css";
import s from "./reports.module.css";

export const errors: Record<ReportError, string> = {
  limit: "Забагато записів для точного підсумку. Часткові дані не показуємо.",
  session: "Перевірте права доступу або увійдіть знову.",
  unavailable: "Не вдалося завантажити звіт.",
  index: "Індекс для звіту ще недоступний.",
  campaign: "Немає налаштованої кампанії.",
  incomplete: "Частина записів неповна. Підсумок недоступний.",
};
export const timestamp = new Intl.DateTimeFormat("uk-UA", {
  timeZone: "Europe/Kyiv",
  dateStyle: "short",
  timeStyle: "short",
});
export type ReportFooter = (label?: string, at?: number) => ReactNode;
export function Report<T extends object>({
  title,
  help,
  load,
  children,
  updatedLabel = "Оновлено",
}: {
  updatedLabel?: string;
  title: string;
  help: string;
  load: () => Promise<Result<T>>;
  children: (data: T, footer: ReportFooter) => ReactNode;
}) {
  const [result, setResult] = useState<Result<T>>();
  const [pending, setPending] = useState(false);
  const ref = useChartHeight(pending);
  async function read() {
    setPending(true);
    try {
      setResult(await load());
    } catch {
      setResult({ error: "unavailable" });
    } finally {
      setPending(false);
    }
  }
  return (
    <section className={a.surface}>
      <div className={a.toolbar}>
        <h2>{title}</h2>
        <StaffHelp label={title} text={help} />
      </div>
      <div ref={ref} className={s.body} aria-busy={pending}>
        {pending ? (
          <div className={s.center}>
            <StaffBusy />
          </div>
        ) : !result ? (
          <ChartMask label={"Переглянути · " + title} onReveal={read} />
        ) : "error" in result ? (
          <StaffNotice message={errors[result.error]}>
            <button type="button" className={c.button} onClick={read}>
              Спробувати ще
            </button>
          </StaffNotice>
        ) : (
          <ChartEntrance>
            {children(result.data, (label = updatedLabel, at = result.at) => (
              <div className={a.toolbar}>
                {label && (
                  <small>
                    {label} {timestamp.format(at)} · Київ
                  </small>
                )}
                <button
                  type="button"
                  title="Згорнути"
                  aria-label={"Згорнути · " + title}
                  className={a.more}
                  onClick={() => {
                    setResult(undefined);
                    requestAnimationFrame(() =>
                      ref.current?.querySelector("button")?.focus(),
                    );
                  }}
                >
                  <StaffIcon name="fold" />
                </button>
              </div>
            ))}
          </ChartEntrance>
        )}
      </div>
    </section>
  );
}

export function Switch<T extends number | string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly (readonly [T, string])[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div role="group" className={s.periods} aria-label={label}>
      {options.map(([id, text]) => (
        <button
          key={id}
          type="button"
          aria-pressed={value === id}
          onClick={() => onChange(id)}
        >
          {text}
        </button>
      ))}
    </div>
  );
}
export function dateLabel(day: string) {
  return day.split("-").reverse().join(".");
}
export const num = new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 1 });
export const money = (minor: number) =>
  new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 2 }).format(
    minor / 100,
  ) + " грн";
export const signed = (v: number) => (v > 0 ? "+" : "");
