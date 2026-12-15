"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Position } from "@/content/promo-profiles";
import { Overhead } from "./overhead";
import s from "@/styles/storefront/promo-angle.module.css";

export function PromoAngle({
  children,
  ...photo
}: {
  children: ReactNode;
  positions: Position[];
  ids: string[];
  alt: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const [requested, request] = useState(false);
  const [ready, setReady] = useState(false);
  const [active, setActive] = useState(false);
  useEffect(() => {
    const frame = ref.current!;
    const card =
      frame.closest<HTMLElement>("article[data-set]") ?? frame.closest("a")!;
    const home = card.tagName === "ARTICLE";
    const root = document.documentElement;
    const mobile = matchMedia("(max-width:760px), (hover:none)");
    const fine = matchMedia("(hover:hover) and (pointer:fine)");
    let scheduled = 0,
      inside = false,
      wanted = false,
      over = false;
    function update() {
      scheduled = 0;
      if (!inside || document.hidden || root.classList.contains("lock")) return;
      if (root.classList.contains("rm") || root.classList.contains("static")) {
        over = wanted = false;
        if (!frame.hasAttribute("data-ready")) request(false);
        setActive(false);
        return;
      }
      if (home && mobile.matches) {
        const rect = frame.getBoundingClientRect();
        const center = rect.top + rect.height / 2;
        const slack = over ? 18 : 0;
        over =
          scrollY > 36 &&
          center < innerHeight * 0.46 + slack &&
          center > innerHeight * 0.055 - slack;
      } else over = false;
      const show =
        over ||
        (fine.matches && card.matches(":hover")) ||
        card.matches(":focus-visible,:has(:focus-visible)");
      if (show === wanted) return;
      wanted = show;
      if (show) request(true);
      else if (!frame.hasAttribute("data-ready")) request(false);
      setActive(show);
    }
    function schedule() {
      if (!scheduled && inside) scheduled = requestAnimationFrame(update);
    }
    function syncScroll() {
      window.removeEventListener("scroll", schedule);
      if (
        home &&
        inside &&
        mobile.matches &&
        !root.classList.contains("rm") &&
        !root.classList.contains("static") &&
        !root.classList.contains("lock") &&
        !document.hidden
      )
        window.addEventListener("scroll", schedule, { passive: true });
      schedule();
    }
    if (!window.IntersectionObserver) return;
    const io = new IntersectionObserver(([entry]) => {
      inside = !!entry?.isIntersecting;
      if (!inside) {
        over = wanted = false;
        if (!frame.hasAttribute("data-ready")) request(false);
        setActive(false);
      }
      syncScroll();
    });
    io.observe(frame);
    const changes = new MutationObserver(syncScroll);
    changes.observe(root, { attributes: true, attributeFilter: ["class"] });
    const events = ["pointerenter", "pointerleave", "focusin", "focusout"];
    events.forEach((type) => card.addEventListener(type, schedule));
    document.addEventListener("visibilitychange", syncScroll);
    window.addEventListener("resize", schedule);
    mobile.addEventListener("change", syncScroll);
    return () => {
      io.disconnect();
      changes.disconnect();
      cancelAnimationFrame(scheduled);
      events.forEach((type) => card.removeEventListener(type, schedule));
      document.removeEventListener("visibilitychange", syncScroll);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule);
      mobile.removeEventListener("change", syncScroll);
    };
  }, []);
  useEffect(() => {
    if (!requested) return;
    const top = ref.current!.querySelector("[data-overhead]")!;
    let cancelled = false;
    Promise.all(
      Array.from(top.querySelectorAll("img"), (img) => img.decode()),
    ).then(
      () => {
        if (!cancelled) setReady(true);
      },
      () => {
        if (!cancelled) request(false);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [requested]);
  const show = active && ready;
  return (
    <span
      className={s.angle}
      ref={ref}
      data-ready={ready || undefined}
      data-top={show || undefined}
    >
      <span className={s.profile} aria-hidden={show}>
        {children}
      </span>
      {requested && (
        <span
          className={s.above}
          data-overhead=""
          aria-hidden={!show}
          onErrorCapture={() => {
            setReady(false);
            request(false);
          }}
        >
          <Overhead {...photo} mode="card" />
        </span>
      )}
    </span>
  );
}
