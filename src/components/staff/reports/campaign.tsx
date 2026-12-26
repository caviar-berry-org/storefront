"use client";
import { useState } from "react";
import { loadCampaign } from "@/app/(staff)/admin/report-actions";
import type { campaignResults } from "@/domain/campaign-results";
import { Report, Switch, money, dateLabel } from "./report";
import { AnalyticsList } from "../analytics-list";
import { StatusBadge } from "../status-badge";
import { MetricStrips } from "../metric-strips";
import a from "../dashboard-analytics.module.css";
import s from "./reports.module.css";
function Results({
  data,
}: {
  data: NonNullable<ReturnType<typeof campaignResults>>;
}) {
  const [metric, setMetric] = useState<"units" | "amount">("units");
  const [period, setPeriod] = useState<"full" | "recent">("full");
  if (data.today < data.startsOn)
    return <p>Кампанія почнеться {dateLabel(data.startsOn)}.</p>;
  const p = data[period] ?? data.full;
  const rows = [...p.rows].sort((a, b) => b[metric] - a[metric]);
  const peak = rows[0]?.[metric] || 1;
  return (
    <>
      <div className={a.toolbar}>
        {data.recent && (
          <Switch
            label="Період кампанії"
            value={period}
            options={[
              ["full", "За кампанію"],
              ["recent", "7 повних днів"],
            ]}
            onChange={setPeriod}
          />
        )}
        <small>
          {dateLabel(p.start)} – {dateLabel(p.finish)}
          {p.finish === data.today ? " · сьогоднішній день ще триває" : ""}
        </small>
      </div>
      <div className={a.toolbar}>
        <div>
          <strong className={a.figure}>{money(p.amount)}</strong>
          <div className={s.totals}>
            <span>
              Наборів <b>{p.units}</b>
            </span>
            <span>
              Оплачених замовлень <b>{p.count}</b>
            </span>
          </div>
        </div>
        <Switch
          label="Ранжувати набори"
          options={[
            ["units", "шт."],
            ["amount", "грн"],
          ]}
          value={metric}
          onChange={setMetric}
        />
      </div>
      {rows.length ? (
        <AnalyticsList
          title="Внесок наборів"
          heading="h3"
          limit={7}
          rows={rows.map((r) => ({
            key: r.id,
            content: (
              <div className={s.rank} data-empty={!r[metric] || undefined}>
                <strong>
                  {r.name}
                  {(r.archived || r.paused) && (
                    <>
                      {" "}
                      <StatusBadge tone="closed">
                        {r.archived ? "Архів" : "На паузі"}
                      </StatusBadge>
                    </>
                  )}
                </strong>
                <MetricStrips
                  name={r.name}
                  bars={[
                    {
                      key: metric,
                      label: metric === "units" ? "Наборів" : "Після знижок",
                      width: (100 * r[metric]) / peak,
                      count:
                        metric === "units" ? r.units + " шт." : money(r.amount),
                      detail: (
                        <span>
                          Замовлень · {r.orders} · {r.versions} вар. складу
                        </span>
                      ),
                    },
                  ]}
                />
                <span>
                  {metric === "units" ? money(r.amount) : r.units + " шт."}
                  <small>
                    Замовлень · {r.orders}
                    {r.versions > 1 ? " · складів " + r.versions : ""}
                  </small>
                </span>
              </div>
            ),
          }))}
        />
      ) : (
        <p>Поки немає наборів для звіту.</p>
      )}
    </>
  );
}
export function CampaignReport() {
  return (
    <Report
      title="Оплачені набори"
      help="Рахуємо замовлення, оформлені під час кампанії й оплачені до моменту оновлення. У сумі лише набори після знижок. Одне замовлення з різними наборами входить у підсумок один раз. Звіт охоплює лише поточну кампанію. Архівні набори й нові копії показано окремо. Зміни в межах однієї картки підсумовано разом. Оновлення щогодини."
      load={loadCampaign}
    >
      {(data, footer) => (
        <>
          <Results data={data} />
          {footer()}
        </>
      )}
    </Report>
  );
}
