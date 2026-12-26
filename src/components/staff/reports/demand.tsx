"use client";
import { useState } from "react";
import { loadQueue, loadRequests } from "@/app/(staff)/admin/report-actions";
import type { labelDemand } from "@/domain/restock-demand";
import { shiftDate } from "@/domain/report-days";
import { spanLabel } from "@/domain/chart";
import { Report, Switch, signed, type ReportFooter, errors } from "./report";
import { AnalyticsList } from "../analytics-list";
import { StaffNotice, StaffBusy } from "../staff-feedback";
import { MetricStrips } from "../metric-strips";
import a from "../dashboard-analytics.module.css";
import s from "./reports.module.css";
type Demand = ReturnType<typeof labelDemand>;
type Mode = "profiles" | "now" | "month";
function Ranking({ data, mode }: { data: Demand; mode: Mode }) {
  const live = mode === "profiles";
  const rows = data.items
    .filter((r) => live || r[mode] || (mode === "now" && r.before))
    .sort((a, b) => b[mode] - a[mode] || b.age - a.age);
  const peak = rows[0]?.[mode] || 1;
  const from = (n: number) => shiftDate(data.today, -n);
  return (
    <>
      <div className={a.toolbar}>
        <div className={s.totals}>
          <span>
            {live ? "Унікальних профілів" : "Запитів"}{" "}
            <strong>
              {live ? data.profiles : rows.reduce((n, r) => n + r[mode], 0)}
            </strong>
          </span>
        </div>
        {!live && (
          <small>
            {spanLabel(from(mode === "now" ? 7 : 30), from(1))}
            {mode === "now" && " · порівняно з " + spanLabel(from(14), from(8))}
          </small>
        )}
      </div>
      {!!(live && data.unknown) && (
        <small>Додатково запитів без профілю · {data.unknown}</small>
      )}
      {!!data.excluded && (
        <small>
          Поза чергою · {data.excluded} запитів на неактуальні акційні
          пропозиції
        </small>
      )}
      {rows.length ? (
        <AnalyticsList
          title={live ? "Черга за фасуваннями" : "Нові запити"}
          heading="h3"
          rows={rows.map((r) => {
            const delta = r.now - r.before;
            const extra = live
              ? "Найдовше · " +
                (r.age ? r.age + " дн." : "від сьогодні") +
                (r.unknown ? " · без профілю " + r.unknown : "")
              : mode === "now"
                ? r.before + " → " + r.now + " (" + signed(delta) + delta + ")"
                : "За останні 7 днів · " + r.now;
            return {
              key: String(r.index),
              content: (
                <div className={s.rank} data-empty={!r[mode] || undefined}>
                  <strong>{r.name}</strong>
                  <MetricStrips
                    name={r.name}
                    bars={[
                      {
                        key: mode,
                        label: live ? "Профілів" : "Запитів",
                        width: (100 * r[mode]) / peak,
                        count: String(r[mode]),
                        detail: <span>{extra}</span>,
                      },
                    ]}
                  />
                  <span>{extra}</span>
                </div>
              ),
            };
          })}
        />
      ) : (
        <p>
          {live
            ? "Зараз ніхто не чекає на сповіщення."
            : "За цей час нових запитів немає."}
        </p>
      )}
    </>
  );
}
function DemandView({
  queue,
  footer,
}: {
  queue: Demand;
  footer: ReportFooter;
}) {
  const [mode, setMode] = useState<Mode>("profiles");
  const [recent, setRecent] =
    useState<Awaited<ReturnType<typeof loadRequests>>>();
  const [busy, setBusy] = useState(false);
  async function choose(next: Mode) {
    setMode(next);
    if (next === "profiles" || busy || (recent && "data" in recent)) return;
    setBusy(true);
    try {
      setRecent(await loadRequests());
    } catch {
      setRecent({ error: "unavailable" });
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Switch
        label="Період попиту"
        value={mode}
        onChange={choose}
        options={[
          ["profiles", "Чекають зараз"],
          ["now", "7 днів"],
          ["month", "30 днів"],
        ]}
      />
      {mode === "profiles" ? (
        <>
          <Ranking data={queue} mode={mode} />
          {footer()}
        </>
      ) : busy || !recent ? (
        <StaffBusy />
      ) : "error" in recent ? (
        <StaffNotice message={errors[recent.error]}>
          <button
            type="button"
            className={s.action}
            onClick={() => choose(mode)}
          >
            Спробувати ще
          </button>
        </StaffNotice>
      ) : (
        <>
          <Ranking data={recent.data} mode={mode} />
          {footer("Запити оновлено", recent.at)}
        </>
      )}
      {mode !== "profiles" &&
        (!recent || busy || "error" in recent) &&
        footer("")}
    </>
  );
}
export function DemandReport() {
  return (
    <Report
      title="Попит на відсутні товари"
      help="У черзі лише нові необроблені заявки. Повторні запити одного профілю на те саме фасування враховано один раз. У загальній кількості профіль рахуємо один раз для всіх товарів. Вага могла бути початковою на картці. За 7 і 30 повних днів рахуємо всі запити незалежно від статусу, за 7 днів порівнюємо з попередніми 7."
      load={loadQueue}
      updatedLabel="Чергу оновлено"
    >
      {(data, footer) => <DemandView queue={data} footer={footer} />}
    </Report>
  );
}
