"use client";
import { useId, useState, type Ref, type ReactNode } from "react";
import { StaffHelp } from "./staff-help";
import { StaffIcon } from "./staff-icon";
import styles from "./dashboard-analytics.module.css";

export function AnalyticsList({
  title,
  rows,
  children,
  help,
  panelRef,
  heading: Heading = "h4",
  limit = 3,
}: {
  title: string;
  rows: { key: string; content: ReactNode }[];
  heading?: "h3" | "h4";
  panelRef?: Ref<HTMLElement>;
  limit?: number;
  help?: string;
  children?: ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const action = expanded ? "Згорнути" : "Більше";
  return (
    <section ref={panelRef} className={styles.list}>
      <div className={styles.toolbar}>
        <Heading>{title}</Heading>
        <div className={styles.listActions}>
          {rows.length > limit && (
            <button
              type="button"
              className={styles.more}
              title={action}
              aria-label={action + " · " + title}
              aria-controls={id}
              aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}
            >
              <StaffIcon name={expanded ? "fold" : "more"} />
            </button>
          )}
          {help && (
            <StaffHelp label={"Про блок «" + title + "»"} text={help} compact />
          )}
        </div>
      </div>
      {children}
      <ul id={id}>
        {(expanded ? rows : rows.slice(0, limit)).map((row) => (
          <li key={row.key}>{row.content}</li>
        ))}
      </ul>
    </section>
  );
}
