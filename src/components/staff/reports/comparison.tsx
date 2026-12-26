import { useId, useState, type ReactNode } from "react";
import type { compareSales } from "@/domain/sales-comparison";
import { StaffHelp } from "../staff-help";
import { StaffIcon } from "../staff-icon";
import { money, num, signed } from "./report";
import a from "../dashboard-analytics.module.css";
import s from "./reports.module.css";

export function Change({
  delta,
  format,
  children,
}: {
  delta: number;
  format: (n: number) => string;
  children?: ReactNode;
}) {
  const direction = delta > 0 ? "up" : delta < 0 ? "down" : "flat";
  return (
    <div className={s.change} data-direction={direction}>
      <span>
        <StaffIcon name="arrow" />
        {delta ? signed(delta) + format(delta) : "Без змін"}
      </span>
      {delta !== 0 && children}
    </div>
  );
}

export function ComparisonTable({
  title,
  first,
  labels,
  last = "Зміна",
  children,
}: {
  title: string;
  first: string;
  labels: readonly string[];
  last?: string;
  children: ReactNode;
}) {
  return (
    <div className={s.tableWrap}>
      <table className={s.comparison} aria-label={title}>
        <thead>
          <tr>
            <th scope="col">{first}</th>
            <th scope="col">{labels[0]}</th>
            <th scope="col">{labels[1]}</th>
            <th scope="col">{last}</th>
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export function GoodsComparison({
  goods,
  labels,
}: {
  goods: NonNullable<ReturnType<typeof compareSales>["goods"]>;
  labels: [string, string];
}) {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const title = "Зміна за товарами";
  const action = expanded ? "Менше" : "Більше";
  const limit = 3;
  return (
    <section className={a.list}>
      <div className={s.goods}>
        <div className={a.toolbar}>
          <h3>{title}</h3>
          <StaffHelp
            compact
            label={"Про блок «" + title + "»"}
            text="У кожному періоді показано кількість і суму після знижок. Першими йдуть товари з найбільшою зміною суми. Копії наборів рахуються окремо. Зміни в межах однієї картки підсумовано разом."
          />
        </div>
        <div id={id}>
          <ComparisonTable
            title={title}
            first="Товар"
            labels={labels}
            last="Зміна суми"
          >
            {goods.slice(0, expanded ? undefined : limit).map((g) => (
              <tr key={g.sku}>
                <th scope="row">{g.name}</th>
                <td>
                  {num.format(g.beforeQty)} шт.<small>{money(g.before)}</small>
                </td>
                <td>
                  <b>{num.format(g.nowQty)} шт.</b>
                  <small>{money(g.now)}</small>
                </td>
                <td>
                  <Change delta={g.now - g.before} format={money} />
                </td>
              </tr>
            ))}
          </ComparisonTable>
        </div>
        {goods.length > limit && (
          <div className={a.packFooter}>
            <button
              className={a.more}
              aria-label={action + " · " + title}
              title={action}
              type="button"
              aria-expanded={expanded}
              aria-controls={id}
              onClick={() => setExpanded(!expanded)}
            >
              <StaffIcon name={expanded ? "fold" : "more"} />
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
