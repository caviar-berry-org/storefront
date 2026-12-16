import { catalogStaffCopy as copy } from "@/i18n/catalog-staff-uk";
import styles from "./catalog.module.css";

export function AvailabilityField({
  kind,
  checked,
  name = "manualOutOfStock",
}: {
  kind: keyof typeof copy.pauseHelp;
  checked?: boolean;
  name?: string;
}) {
  return (
    <div>
      <label>
        <input type="checkbox" name={name} defaultChecked={checked} />{" "}
        {copy.manualOutOfStock}
      </label>
      <p className={styles.muted}>{copy.pauseHelp[kind]}</p>
    </div>
  );
}

export const availabilityConfirmation = {
  title: copy.changeAvailability,
  body: copy.changeAvailabilityBody,
  label: copy.save,
};
