"use client";
import { useState } from "react";
import { loadSpeed } from "@/app/(staff)/admin/report-actions";
import { dayDistance } from "@/domain/report-days";
import { speedRows } from "@/domain/stock-speed";
import { unbatchedQuantity } from "@/domain/managed-catalog";
import { spanLabel } from "@/domain/chart";
import { Report, Switch, num, dateLabel, timestamp } from "./report";
import { DailyBars } from "./daily-bars";
import { DemandReport } from "./demand";
import { AnalyticsList } from "../analytics-list";
import a from "../dashboard-analytics.module.css";
import s from "./reports.module.css";
type Row = ReturnType<typeof speedRows>[number];
function deadline(date: string, today: string) {
  const n = dayDistance(today, date);
  return (
    dateLabel(date) +
    " · " +
    (n < 0 ? "строк минув" : n === 0 ? "сьогодні" : "ще " + n + " дн.")
  );
}
function Pack({
  row: r,
  today,
  peak,
}: {
  row: Row;
  today: string;
  peak: number;
}) {
  const [open, setOpen] = useState(false);
  const first = r.stock.batches[0];
  const rest = unbatchedQuantity(r.stock);
  return (
    <details className={s.pack} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <span>
          <strong>
            {r.name} · {r.weight} г
          </strong>
          <small>
            {first ? "До " + deadline(first.expiresOn, today) : "Без партій"}
          </small>
        </span>
        <span>
          Продано <b>{num.format(r.units)}</b>
          <small>
            {r.rate > 0 && r.rate < 0.1 ? "<0,1" : num.format(r.rate)} шт./день
          </small>
        </span>
        <span>
          Вільно <b>{r.free === null ? "—" : num.format(r.free)}</b>
          <small>Резерв · {r.stock.reserved}</small>
        </span>
        <span>
          {r.state ?? (
            <b className={s.cover}>
              {r.cover !== null && r.cover < 0.1
                ? "Менш як 0,1 дня"
                : "На " + num.format(r.cover ?? 0) + " дн."}
            </b>
          )}
          {r.cover !== null && (
            <span className={a.track} aria-hidden="true">
              <i
                className={a.bar}
                style={{ width: (r.cover / peak) * 100 + "%" }}
              />
            </span>
          )}
        </span>
      </summary>
      {open && (
        <div className={s.detail}>
          <DailyBars
            key={r.days.length}
            stacked
            labels={["Окремо", "У наборах"]}
            points={r.days}
            format={(n) => num.format(n) + " шт."}
          />
          {r.stock.quantity !== null && (
            <div className={s.tableWrap}>
              <table className={s.table}>
                <thead>
                  <tr>
                    <th>Партія</th>
                    <th>Придатність</th>
                    <th>На складі, шт.</th>
                  </tr>
                </thead>
                <tbody>
                  {r.stock.batches.map((b, i) => (
                    <tr key={i}>
                      <th scope="row">{b.code}</th>
                      <td>{deadline(b.expiresOn, today)}</td>
                      <td>{b.quantity}</td>
                    </tr>
                  ))}
                  {!!rest && (
                    <tr>
                      <th scope="row">Без партії</th>
                      <td>—</td>
                      <td>{rest}</td>
                    </tr>
                  )}
                  <tr>
                    <th scope="row">Разом із резервом</th>
                    <td />
                    <td>{r.stock.quantity}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </details>
  );
}
function Speed({
  data,
}: {
  data: Parameters<typeof speedRows>[0] & { today: string; paidAt: number };
}) {
  const [length, setLength] = useState<7 | 14 | 30>(14);
  const rows = speedRows(data, length);
  const peak = rows[0]?.cover ?? 0;
  if (!rows.length) return <p>Немає фасувань для розрахунку.</p>;
  return (
    <>
      <div className={a.toolbar}>
        <Switch
          label="Період реалізації"
          value={length}
          options={[
            [7, "7 днів"],
            [14, "14 днів"],
            [30, "30 днів"],
          ]}
          onChange={setLength}
        />
        <small>
          {spanLabel(data.days.at(-length)!, data.days.at(-1)!)} · Оплати
          оновлено {timestamp.format(data.paidAt)}
        </small>
      </div>
      <AnalyticsList
        title="Запас за фасуваннями"
        heading="h3"
        detail={peak ? "За спаданням запасу в днях" : undefined}
        help="Найдовша смуга відповідає найбільшій кількості днів запасу. Решта пропорційні їй. Фасування без прогнозу показуємо в кінці."
        rows={rows.map((r) => ({
          key: r.id,
          content: <Pack row={r} today={data.today} peak={peak} />,
        }))}
      />
    </>
  );
}
export function InventoryReports() {
  return (
    <div className={s.inventory}>
      <Report
        title="Швидкість реалізації"
        updatedLabel="Залишки оновлено"
        help="Банки з оплачених замовлень зі списаним запасом, зокрема у складі наборів, за датою оплати. Вільний залишок ділимо на середню кількість за повний день. Минулі паузи можуть занижувати темп. Це орієнтир. Строки партій нагадують про перевірку, резерв спільний для фасування. Розкрийте рядок для деталей."
        load={loadSpeed}
      >
        {(data, footer) => (
          <>
            <Speed data={data} />
            {footer()}
          </>
        )}
      </Report>
      <DemandReport />
    </div>
  );
}
