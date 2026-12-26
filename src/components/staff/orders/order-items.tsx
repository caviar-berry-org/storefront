import {
  orderExtras,
  orderLineLabel,
  type Order,
  type OrderPack,
} from "@/domain/orders";
import { validCatalogId } from "@/domain/managed-catalog";
import { ordersCopy as copy } from "@/i18n/orders-staff-uk";
import { formatMoney } from "@/lib/format-money";
import { StaffHelp } from "../staff-help";
import { AdminLink } from "../admin-link";
import styles from "./orders.module.css";

const money = (minor: number) => formatMoney(minor, "ua");

export function OrderItems({
  order,
  canOpenInventory,
}: {
  order: Order;
  canOpenInventory: boolean;
}) {
  function positions(lines: (Order["lines"][number] | OrderPack)[]) {
    return (
      <ul className={styles.lines}>
        {lines.map((line, index) => {
          const sale = "unitPriceMinor" in line;
          const set = sale && line.kind === "promo-sets";

          const href = !canOpenInventory
            ? null
            : set
              ? "/admin/products/inventory"
              : validCatalogId(line.productId) && validCatalogId(line.variantId)
                ? `/admin/products/inventory/${line.productId}/${line.variantId}?fromOrder=${order.id}`
                : null;
          const label = sale
            ? orderLineLabel(line, copy.weight, " · ")
            : `${line.name} · ${line.weightGrams} ${copy.weight}`;
          return (
            <li key={`${line.variantId}-${index}`}>
              <div>
                {href ? (
                  <AdminLink
                    href={href}
                    title={copy.inventory}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {label}
                  </AdminLink>
                ) : (
                  <strong>{label}</strong>
                )}
                {sale && (
                  <div className={styles.muted}>
                    <strong>
                      {line.quantity} {copy.unit}
                    </strong>{" "}
                    × {money(line.unitPriceMinor)}
                  </div>
                )}
                {line.batches?.map((batch, batchIndex) => (
                  <div className={styles.muted} key={batchIndex}>
                    {copy.batch} {batch.code} ·{" "}
                    <strong>
                      {batch.quantity} {copy.unit}
                    </strong>{" "}
                    · {copy.expires}{" "}
                    <time dateTime={batch.expiresOn}>
                      {batch.expiresOn.split("-").reverse().join(".")}
                    </time>
                  </div>
                ))}
              </div>
              <strong>
                {sale
                  ? money(line.quantity * line.unitPriceMinor)
                  : line.quantity + " " + copy.unit}
              </strong>
              {set && (
                <div className={styles.setContents}>
                  <div>{copy.perSet}</div>
                  <ul>
                    {line.items.map((item) => (
                      <li key={item.variantId}>
                        {item.name} · {item.weightGrams} {copy.weight}{" "}
                        <strong>× {item.quantity}</strong>
                      </li>
                    ))}
                    {orderExtras(line).map((extra, index) => (
                      <li key={index}>{extra}</li>
                    ))}
                  </ul>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    );
  }
  return (
    <>
      {positions(order.lines)}
      <dl className={styles.totals}>
        <div>
          <dt>{copy.subtotal}</dt>
          <dd>{money(order.subtotalMinor)}</dd>
        </div>
        <div>
          <dt>
            {copy.discount}
            {order.promotion &&
              ` · ${order.promotion.code} (${order.promotion.percent}%)`}
          </dt>
          <dd>{money(order.discountMinor)}</dd>
        </div>
        {order.shippingMinor !== undefined && (
          <div>
            <dt>{copy.shipping}</dt>
            <dd>{money(order.shippingMinor)}</dd>
          </div>
        )}
        <div>
          <dt>
            <strong>{copy.total}</strong>
          </dt>
          <dd>
            <strong>{money(order.totalMinor)}</strong>
          </dd>
        </div>
      </dl>
      {order.inventoryLines && (
        <>
          <div className={styles.packingHeading}>
            <h3>{copy.packing}</h3>
            <StaffHelp
              label={copy.packing}
              text="Якщо укомплектувати замовлення неможливо, погодьте з покупцем заміну або повернення коштів"
            />
          </div>
          {positions(order.inventoryLines)}
        </>
      )}
    </>
  );
}
