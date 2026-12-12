import type { ReactNode } from "react";
import styles from "./staff.module.css";

export function AdminDashboard({
  metrics,
  trend,
  analytics,
  geography,
}: {
  metrics: ReactNode;
  trend: ReactNode;
  analytics: ReactNode;
  geography: ReactNode;
}) {
  return (
    <>
      {metrics}
      {analytics}
      <div className={styles.dashboardSection}>{trend}</div>
      {geography}
    </>
  );
}
