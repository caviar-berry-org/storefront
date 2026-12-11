"use client";
import { useId, useState, type ReactNode } from "react";
import { StaffIcon } from "./staff-icon";
import styles from "./dashboard-analytics.module.css";

export function AnalyticsList({
  title,
  rows,
  children,
}: {
  title: string;
  rows: { key: string; content: ReactNode }[];
  children?: ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const action = expanded ? "Згорнути" : "Більше";
  return (
    <section className={styles.list}>
      <div className={styles.toolbar}>
        <h4>{title}</h4>
        {rows.length > 3 && (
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
      </div>
      {children}
      <ul id={id}>
        {(expanded ? rows : rows.slice(0, 3)).map((row) => (
          <li key={row.key}>{row.content}</li>
        ))}
      </ul>
    </section>
  );
}
