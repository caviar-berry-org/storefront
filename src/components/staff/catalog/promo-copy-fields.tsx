"use client";

import type { PromoCopy } from "@/domain/promo-campaign";
import { locales } from "@/i18n/routing";
import { StaffLanguage } from "../staff-language";
import { CatalogText } from "./catalog-text";
import styles from "./catalog.module.css";

export type FieldError = (name: string) => string | undefined;

export function PromoCopyFields({
  name,
  label,
  value,
  required,
  limit,
  error,
  area,
}: {
  name: string;
  label: string;
  value?: PromoCopy;
  required?: boolean;
  area?: boolean;
  limit: number;
  error: FieldError;
}) {
  return (
    <div className={styles.pair}>
      {locales.map((locale) => (
        <CatalogText
          key={locale}
          name={`${name}.${locale}`}
          label={
            <>
              {label} · <StaffLanguage locale={locale} />
            </>
          }
          value={value?.[locale]}
          required={required}
          area={area}
          limit={limit}
          error={error(`${name}.${locale}`)}
        />
      ))}
    </div>
  );
}
