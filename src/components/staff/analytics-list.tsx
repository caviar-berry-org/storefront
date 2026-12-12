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
  detail,
  panelRef,
  heading: Heading = "h4",
  limit = 3,
  measureRows = limit,
}: {
  title: string;
  rows: { key: string; content: ReactNode }[];
  heading?: "h3" | "h4";
  panelRef?: Ref<HTMLDivElement>;
  limit?: number;
  measureRows?: number;
  help?: string;
  detail?: ReactNode;
  children?: ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const [hasOpened, setHasOpened] = useState(false);
  const id = useId();
  const action = expanded ? "Менше" : "Більше";
  const hasMore = rows.length > limit;
  const showExtra = hasMore && expanded;
  const disclosure = hasMore && (
    <button
      type="button"
      className={styles.more}
      title={action}
      aria-label={action + " · " + title}
      aria-controls={id}
      aria-expanded={expanded}
      onClick={() => {
        setHasOpened(true);
        setExpanded(!expanded);
      }}
    >
      <StaffIcon name={expanded ? "fold" : "more"} />
    </button>
  );
  return (
    <section className={styles.list} data-list-expanded={showExtra}>
      <div ref={panelRef}>
        <div className={styles.toolbar}>
          <Heading>{title}</Heading>
          {detail && <small className={styles.listDetail}>{detail}</small>}
          <div className={styles.listActions}>
            {help && (
              <StaffHelp
                label={"Про блок «" + title + "»"}
                text={help}
                compact
              />
            )}
          </div>
        </div>
        {children}
        <ul
          className={styles.packPreview}
          data-fade={(hasMore && !expanded) || undefined}
        >
          {rows.slice(0, limit).map((row) => (
            <li key={row.key}>{row.content}</li>
          ))}
        </ul>
        <div
          id={id}
          className={styles.packExtra}
          data-expanded={showExtra}
          inert={!showExtra}
          aria-hidden={!showExtra || undefined}
          onTransitionEnd={(event) => {
            if (
              event.target === event.currentTarget &&
              event.propertyName === "grid-template-rows" &&
              !showExtra
            ) {
              const trigger =
                event.currentTarget.nextElementSibling?.querySelector("button");
              if (trigger === document.activeElement)
                trigger?.scrollIntoView({ block: "nearest" });
            }
          }}
        >
          <ul>
            {rows
              .slice(limit, hasOpened ? undefined : measureRows)
              .map((row) => (
                <li key={row.key}>{row.content}</li>
              ))}
          </ul>
        </div>
        {hasMore && <div className={styles.packFooter}>{disclosure}</div>}
      </div>
    </section>
  );
}
