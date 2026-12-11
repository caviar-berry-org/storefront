import type { ReactNode } from "react";
import { StaffBackLink } from "./staff-back-link";
import styles from "./staff.module.css";

export function StaffHeading({
  title,
  back,
  action,
  badges,
  subtitle,
  tools,
  level = "h1",
}: {
  title: string;
  back?: { href: string; label: string };
  action?: ReactNode;
  badges?: ReactNode;
  subtitle?: ReactNode;
  tools?: ReactNode;
  level?: "h1" | "h2";
}) {
  const Heading = level;
  const heading = badges ? (
    <div className={styles.titleWithBadges}>
      <Heading>{title}</Heading>
      {badges}
    </div>
  ) : (
    <Heading>{title}</Heading>
  );
  return (
    <header className={styles.pageHeader} data-level={level}>
      <div className={styles.titleActions}>
        {back && <StaffBackLink {...back} />}
        {subtitle ? (
          <div>
            {heading}
            {subtitle}
          </div>
        ) : (
          heading
        )}
        {action}
      </div>
      {tools}
    </header>
  );
}
