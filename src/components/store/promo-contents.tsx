"use client";
import { useRef, type ReactNode } from "react";
import s from "@/styles/storefront/christmas.module.css";

export function PromoContents({ children }: { children: ReactNode }) {
  const hover = useRef<string | undefined>(undefined);
  const focus = useRef<string | undefined>(undefined);
  const active = useRef<string | undefined>(undefined);
  function update(container: HTMLElement) {
    const next = hover.current ?? focus.current;
    if (next === active.current) return;
    const style = container.closest("article")!.style;
    if (active.current !== undefined)
      style.removeProperty("--jar-" + active.current);
    if (next !== undefined) {
      style.setProperty("--other-jars", "0.47");
      style.setProperty("--jar-" + next, "1");
    } else style.removeProperty("--other-jars");
    active.current = next;
  }
  return (
    <div
      className={s.contents}
      onPointerOver={(e) => {
        if (e.pointerType === "touch") return;
        hover.current = (e.target as Element).closest<HTMLElement>(
          "a[data-item]",
        )?.dataset.item;
        update(e.currentTarget);
      }}
      onPointerLeave={(e) => {
        hover.current = undefined;
        update(e.currentTarget);
      }}
      onFocus={(e) => {
        focus.current = e.target.dataset.item;
        update(e.currentTarget);
      }}
      onBlur={(e) => {
        focus.current = undefined;
        update(e.currentTarget);
      }}
    >
      {children}
    </div>
  );
}
