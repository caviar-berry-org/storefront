"use client";
import { useState } from "react";
import { loadSales } from "@/app/(staff)/admin/report-actions";
import { difference, type compareSales } from "@/domain/sales-comparison";
import { spanLabel } from "@/domain/chart";
import { Report, Switch, num, money, signed } from "./report";
import { DailyBars } from "./daily-bars";
import { Change, ComparisonTable, GoodsComparison } from "./comparison";
import a from "../dashboard-analytics.module.css";

type Comparison = ReturnType<typeof compareSales>;
const percent = (n: number) => num.format(100 * n) + "%";
function range(w: Comparison["now"]) {
  return spanLabel(w.days[0]!.day, w.days.at(-1)!.day);
}
function summaryRow(
  label: string,
  before: number | null,
  now: number | null,
  format: (n: number) => string,
  share = false,
) {
  const diff = difference(before, now, share);
  return (
    <tr>
      <th scope="row">{label}</th>
      <td>{before === null ? "—" : format(before)}</td>
      <td>
        <b>{now === null ? "—" : format(now)}</b>
      </td>
      <td>
        {diff ? (
          <Change
            delta={diff.delta}
            format={share ? (n) => num.format(n * 100) + " в. п." : format}
          >
            {!share && (
              <small>
                {diff.rate === null
                  ? "Без бази"
                  : signed(diff.rate) + percent(diff.rate)}
              </small>
            )}
          </Change>
        ) : (
          "—"
        )}
      </td>
    </tr>
  );
}
function ComparisonView({ data }: { data: Comparison }) {
  const { before, now, goods } = data;
  const [metric, setMetric] = useState<"total" | "count">("total");
  const labels: [string, string] = [range(before), range(now)];
  const amount = metric === "total";
  if (!before.count && !now.count)
    return <p>За обидва тижні немає підтверджених оплат.</p>;
  return (
    <>
      <ComparisonTable
        title="Порівняння продажів"
        first="Показник"
        labels={labels}
      >
        {summaryRow("Сума оплат", before.total, now.total, money)}
        {summaryRow("Оплачені замовлення", before.count, now.count, (n) =>
          num.format(n),
        )}
        {summaryRow("Середній чек", before.mean, now.mean, money)}
        {summaryRow(
          "Частка найбільшого чека",
          before.share,
          now.share,
          percent,
          true,
        )}
      </ComparisonTable>
      {before.flags + now.flags > 0 && (
        <small>
          Враховано оплачені замовлення зі статусом «Скасовано» або «Спір» ·{" "}
          {before.flags + now.flags}
        </small>
      )}
      <div className={a.toolbar}>
        <h3>За днями тижня</h3>
        <Switch
          label="Показник продажів"
          options={[
            ["total", "грн"],
            ["count", "Оплати"],
          ]}
          value={metric}
          onChange={setMetric}
        />
      </div>
      <DailyBars
        labels={labels}
        format={amount ? (n) => money(n * 100) : (n) => num.format(n) + " опл."}
        points={now.days.map((d, i) => ({
          day: d.day,
          earlier: before.days[i]!.day,
          a: before.days[i]![metric] / (amount ? 100 : 1),
          b: d[metric] / (amount ? 100 : 1),
        }))}
      />
      {goods ? (
        <GoodsComparison goods={goods} labels={labels} />
      ) : (
        <small>Для розбору за товарами бракує даних.</small>
      )}
    </>
  );
}
export function SalesReport() {
  return (
    <Report
      title="Порівняння продажів"
      help="Останні 7 повних днів за Києвом порівнюємо з попередніми 7 за датою підтвердження оплати. Частка найбільшого чека показує його внесок у суму тижня. Її зміну показуємо у відсоткових пунктах. Тестові покупки виключено."
      load={loadSales}
    >
      {(data, footer) => (
        <>
          <ComparisonView data={data} />
          {footer()}
        </>
      )}
    </Report>
  );
}
