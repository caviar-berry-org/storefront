import type { ComponentProps, ReactNode } from "react";
import { staffCopy } from "@/i18n/staff-uk";
import { StaffIcon } from "./staff-icon";
import styles from "./orders-trend.module.css";

export function ChartReveal({
  label,
  onReveal,
}: {
  label: string;
  onReveal: () => void;
}) {
  return (
    <button
      type="button"
      className={styles.reveal}
      aria-label={label}
      onClick={onReveal}
    >
      <span className={styles.revealIcon} aria-hidden="true">
        <StaffIcon name="eye" />
      </span>
      <span className={styles.revealText}>
        {staffCopy.dashboard.trend.reveal}
      </span>
    </button>
  );
}

export function ChartMask(props: ComponentProps<typeof ChartReveal>) {
  return (
    <div className={styles.mask}>
      <ChartReveal {...props} />
    </div>
  );
}

export function ChartEntrance({ children }: { children: ReactNode }) {
  return (
    <div className={styles.entrance}>
      <div>{children}</div>
    </div>
  );
}
