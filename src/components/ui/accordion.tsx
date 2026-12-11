"use client";
import { Fragment, useId, useState, type ReactNode } from "react";

export function Accordion({
  title,
  children,
  open,
  onToggle,
  heading,
}: {
  title: ReactNode;
  children: ReactNode;
  heading?: "h2" | "h3";
  open?: boolean;
  onToggle?: () => void;
}) {
  const Heading = heading ?? Fragment;
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const isOpen = open ?? expanded;
  return (
    <div className={`acc b-acc${isOpen ? " open" : ""}`}>
      <Heading>
        <button
          className="acc-btn"
          type="button"
          aria-expanded={isOpen}
          aria-controls={id}
          onClick={() => (onToggle ? onToggle() : setExpanded(!expanded))}
        >
          {title}
          <span className="acc-ico" aria-hidden="true" />
        </button>
      </Heading>
      <div className="acc-panel" id={id} inert={!isOpen}>
        <div className="acc-inner">
          <div>{children}</div>
        </div>
      </div>
    </div>
  );
}
