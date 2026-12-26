"use client";

import { useId, useRef, useState } from "react";
import { hasProfilePhoto } from "@/content/promo-profiles";
import {
  promoItemLimit,
  type PromoInventoryPack,
  type PromoSetData,
} from "@/domain/promo-sets";
import { promoStaffCopy as copy } from "@/i18n/promo-staff-uk";
import { StaffSelect } from "../staff-select";
import { StaffFieldError } from "../staff-feedback";
import { CatalogGroup } from "./catalog-group";
import { CatalogText } from "./catalog-text";
import { PromoPreview } from "./promo-preview";
import { PromoStock } from "./promo-stock";
import type { FieldError } from "./promo-copy-fields";
import styles from "./catalog.module.css";

export function PromoComposition({
  initial,
  packs,
  error,
}: {
  initial?: PromoSetData["items"];
  packs: PromoInventoryPack[];
  error: FieldError;
}) {
  const [items, setItems] = useState(() =>
    (initial ?? []).map((item, key) => ({ ...item, key })),
  );
  const nextKey = useRef(initial?.length ?? 0);
  const sectionId = useId();
  return (
    <CatalogGroup title={copy.composition} collapsible initiallyOpen>
      <input
        type="hidden"
        name="itemCount"
        data-staff-text=""
        value={items.length}
      />
      <StaffFieldError id={sectionId + "-items"} message={error("itemCount")} />
      {items.map(({ key, variantId, quantity }, index) => {
        const name = `items.${index}.variantId`;
        const field = sectionId + "-" + key;
        return (
          <div className={styles.group} key={key}>
            <div className={styles.pair}>
              <div>
                <StaffSelect
                  name={name}
                  label={copy.pack}
                  value={variantId}
                  required
                  data-staff-text=""
                  aria-invalid={Boolean(error(name))}
                  aria-describedby={field}
                  onChange={(event) => {
                    const id = event.currentTarget.value;
                    setItems((rows) =>
                      rows.map((row) =>
                        row.key === key ? { ...row, variantId: id } : row,
                      ),
                    );
                  }}
                >
                  <option value="">{copy.selectPack}</option>
                  {variantId &&
                    !packs.some((pack) => pack.id === variantId) && (
                      <option value={variantId}>Фасування недоступне</option>
                    )}
                  {packs.map((pack) => (
                    <option
                      key={pack.id}
                      value={pack.id}
                      disabled={items.some(
                        (row) => row.key !== key && row.variantId === pack.id,
                      )}
                    >
                      {pack.name} · {pack.weight} г
                      {!hasProfilePhoto(pack.id) && " · потрібне власне фото"}
                    </option>
                  ))}
                </StaffSelect>
                <StaffFieldError id={field} message={error(name)} />
              </div>
              <CatalogText
                name={`items.${index}.quantity`}
                label={copy.quantity}
                value={quantity || ""}
                limit={2}
                pattern="[1-9][0-9]?"
                inputMode="numeric"
                required
                onValueChange={(value) =>
                  setItems((rows) =>
                    rows.map((row) =>
                      row.key === key
                        ? { ...row, quantity: Number(value) }
                        : row,
                    ),
                  )
                }
                error={error(`items.${index}.quantity`)}
              />
            </div>
            <div className={styles.rowActions}>
              <button
                type="button"
                className={styles.button}
                onClick={() =>
                  setItems((rows) => rows.filter((row) => row.key !== key))
                }
              >
                {copy.removePack}
              </button>
              <button
                type="button"
                className={styles.button}
                aria-label={`Перемістити фасування ${index + 1} вище`}
                disabled={index === 0}
                onClick={() =>
                  setItems((rows) => {
                    const sorted = [...rows];
                    [sorted[index - 1], sorted[index]] = [
                      sorted[index]!,
                      sorted[index - 1]!,
                    ];
                    return sorted;
                  })
                }
              >
                ↑
              </button>
            </div>
          </div>
        );
      })}
      <div className={styles.controls}>
        <button
          type="button"
          className={styles.button}
          disabled={items.length >= Math.min(packs.length, promoItemLimit)}
          onClick={() => {
            const key = nextKey.current++;
            setItems((rows) => [...rows, { key, variantId: "", quantity: 1 }]);
          }}
        >
          {copy.addPack}
        </button>
      </div>
      <PromoPreview items={items} />
      <PromoStock
        items={items.filter((item) => item.variantId)}
        packs={packs}
      />
    </CatalogGroup>
  );
}
