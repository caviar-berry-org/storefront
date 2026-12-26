"use client";

import { useId, useRef, useState } from "react";
import {
  featuredExtraIndex,
  promoExtraLimit,
  promoExtras,
  type PromoSetData,
} from "@/domain/promo-sets";
import { promoStaffCopy as copy } from "@/i18n/promo-staff-uk";
import { StaffFieldError } from "../staff-feedback";
import { CatalogGroup } from "./catalog-group";
import { PromoCopyFields, type FieldError } from "./promo-copy-fields";
import styles from "./catalog.module.css";

export function PromoExtras({
  data,
  error,
}: {
  data?: PromoSetData;
  error: FieldError;
}) {
  const [rows, setRows] = useState(() =>
    (data ? promoExtras(data) : []).map((item, key) => ({ item, key })),
  );
  const errorId = useId();
  const next = useRef(rows.length);
  const [featured, setFeatured] = useState(data && featuredExtraIndex(data));
  return (
    <CatalogGroup
      title={copy.extras}
      help={copy.extrasHelp}
      collapsible
      initiallyOpen
    >
      <input
        type="hidden"
        name="extraCount"
        data-staff-text=""
        value={rows.length}
      />
      {error("extraCount") && (
        <StaffFieldError id={errorId} message={copy.extrasLength} />
      )}
      {rows.map(({ item, key }, index) => (
        <fieldset className={styles.item} key={key}>
          <legend>
            {copy.extra} {index + 1}
          </legend>
          <PromoCopyFields
            name={`extras.${index}`}
            label={copy.extraName}
            value={item}
            required
            limit={180}
            error={error}
          />
          <label className={styles.packChoice}>
            <input
              type="checkbox"
              name="featuredExtra"
              value={index}
              checked={featured === key}
              onChange={(e) => setFeatured(e.target.checked ? key : undefined)}
            />
            {copy.featured}
          </label>
          <div className={styles.rowActions}>
            <button
              type="button"
              className={styles.button}
              onClick={() => setRows(rows.filter((row) => row.key !== key))}
            >
              {copy.removeExtra}
            </button>
            <button
              type="button"
              className={styles.button}
              aria-label={`Перемістити доповнення ${index + 1} вище`}
              disabled={!index}
              onClick={() => {
                const order = [...rows];
                [order[index - 1], order[index]] = [
                  order[index]!,
                  order[index - 1]!,
                ];
                setRows(order);
              }}
            >
              ↑
            </button>
          </div>
        </fieldset>
      ))}
      <div className={styles.controls}>
        <button
          type="button"
          className={styles.button}
          disabled={rows.length >= promoExtraLimit}
          onClick={() =>
            setRows([
              ...rows,
              { key: next.current++, item: { ua: "", en: "" } },
            ])
          }
        >
          {copy.addExtra}
        </button>
      </div>
    </CatalogGroup>
  );
}
