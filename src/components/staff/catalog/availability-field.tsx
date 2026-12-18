"use client";

import { useState } from "react";
import { catalogStaffCopy as copy } from "@/i18n/catalog-staff-uk";
import { StaffHelp } from "../staff-help";
import { CatalogGroup } from "./catalog-group";
import { CatalogText } from "./catalog-text";
import toggles from "../promotions/promotions.module.css";
import styles from "./catalog.module.css";

export function PackAvailabilityField({
  name,
  checked,
}: {
  name: string;
  checked?: boolean;
}) {
  return (
    <div className={styles.fieldTitle}>
      <label className={styles.settingToggle}>
        <input
          className={toggles.switch}
          type="checkbox"
          name={name}
          defaultChecked={checked}
        />
        {copy.manualOutOfStock}
      </label>
      <StaffHelp
        compact
        label={copy.manualOutOfStock}
        text={copy.pauseHelp.pack}
      />
    </div>
  );
}

export function CatalogAvailability({
  kind,
  data,
  published,
  error,
  visibilityLabel = copy.visibility,
}: {
  kind: Exclude<keyof typeof copy.pauseHelp, "pack">;
  data?: { manualOutOfStock?: boolean; expectedRestockOn?: string };
  published?: boolean;
  error?: string;
  visibilityLabel?: string;
}) {
  const [paused, setPaused] = useState(Boolean(data?.manualOutOfStock));
  return (
    <div className={styles.availabilityGroups}>
      <CatalogGroup
        title={copy.availability}
        help={copy.pauseHelp[kind] + " " + copy.restockHelp}
      >
        <label className={styles.settingToggle}>
          <input
            className={toggles.switch}
            type="checkbox"
            name="manualOutOfStock"
            checked={paused}
            onChange={(event) => setPaused(event.currentTarget.checked)}
          />
          {copy.manualOutOfStock}
        </label>
        <fieldset
          className={styles.restockField}
          hidden={!paused}
          disabled={!paused}
        >
          <CatalogText
            type="date"
            name="expectedRestockOn"
            label={copy.expectedRestockOn}
            value={data?.expectedRestockOn}
            error={error}
          />
        </fieldset>
      </CatalogGroup>
      <CatalogGroup title={copy.publication}>
        <label className={styles.settingToggle}>
          <input
            className={toggles.switch}
            type="checkbox"
            name="published"
            defaultChecked={published}
          />
          {visibilityLabel}
        </label>
      </CatalogGroup>
    </div>
  );
}

export const availabilityConfirmation = {
  title: copy.changeAvailability,
  body: copy.changeAvailabilityBody,
  label: copy.save,
};
