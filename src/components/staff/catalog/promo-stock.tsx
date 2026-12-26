import {
  promoCapacity,
  type PromoInventoryPack,
  type PromoSetData,
} from "@/domain/promo-sets";
import { promoStaffCopy as copy } from "@/i18n/promo-staff-uk";
import { formatMoney } from "@/lib/format-money";
import { AdminLink } from "../admin-link";
import { StaffHelp } from "../staff-help";
import { StaffNotice } from "../staff-feedback";
import styles from "./catalog.module.css";

export function PromoStock({
  items,
  packs,
}: {
  items: PromoSetData["items"];
  packs: PromoInventoryPack[];
}) {
  const byId = new Map(packs.map((pack) => [pack.id, pack]));
  const total = items.reduce(
    (sum, item) =>
      sum + (byId.get(item.variantId)?.priceMinor ?? NaN) * item.quantity,
    0,
  );
  const ready = promoCapacity(
    items,
    new Map(packs.map(({ id, available }) => [id, available])),
  );
  const shortages = items.flatMap(({ variantId, quantity }) => {
    if (!variantId || quantity < 1) return [];
    const pack = byId.get(variantId);
    const available = pack?.available ?? 0;
    return available < quantity
      ? [{ variantId, pack, quantity, available }]
      : [];
  });
  return (
    <div>
      <div className={styles.fieldTitle}>
        <strong>
          {copy.buildable} · {ready}
        </strong>
        <StaffHelp label={copy.buildable} text={copy.buildableHelp} />
      </div>
      {total > 0 && Number.isSafeInteger(total) && (
        <p>
          {copy.packTotal} · {formatMoney(total, "ua")}
        </p>
      )}
      <p className={styles.muted}>{copy.stockNote}</p>
      {shortages.length > 0 && (
        <StaffNotice message={copy.shortage}>
          <div>
            <p>{copy.shortageHelp}</p>
            <ul>
              {shortages.map(({ variantId, pack, quantity, available }) => (
                <li key={variantId}>
                  {pack ? (
                    <AdminLink
                      href={`/admin/products/inventory/${pack.productId}/${pack.id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {pack.name} · {pack.weight} г
                    </AdminLink>
                  ) : (
                    "Фасування недоступне"
                  )}
                  <p>
                    {copy.required} {quantity} · {copy.available} {available} ·{" "}
                    {copy.missing} {quantity - available}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        </StaffNotice>
      )}
    </div>
  );
}
