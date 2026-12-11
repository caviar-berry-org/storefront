import type { ReactNode } from "react";
import { staffCopy } from "@/i18n/staff-uk";
import { ReportCard } from "./report-card";
import styles from "./staff.module.css";

const copy = staffCopy.dashboard;
const reports = [
  { title: copy.regions, icon: "regions" },
  { title: copy.countries, icon: "countries" },
] as const;

export function AdminDashboard({
  metrics,
  trend,
  analytics,
}: {
  metrics: ReactNode;
  trend: ReactNode;
  analytics: ReactNode;
}) {
  return (
    <>
      {metrics}
      {analytics}
      <div className={styles.trendRow}>{trend}</div>
      <div className={styles.reportGrid}>
        {reports.map((report) => (
          <ReportCard key={report.icon} {...report} />
        ))}
      </div>
    </>
  );
}
