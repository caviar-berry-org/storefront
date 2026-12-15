"use client";
import {
  useEffect,
  useLayoutEffect,
  useState,
  useRef,
  type ReactNode,
} from "react";
import { useLocale, useTranslator } from "@/i18n/client";
import { useStore } from "./store-provider";
import s from "@/styles/storefront/promo-detail.module.css";

export function PromoClock({ initial }: { initial: number }) {
  const t = useTranslator(),
    locale = useLocale();
  const { campaignDeadline, promoNow } = useStore();
  const [remaining, setRemaining] = useState(initial);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let handle: number | undefined;
    let visible = true;
    function update() {
      window.clearTimeout(handle);
      if (document.hidden) return;
      const left = Math.max(0, (campaignDeadline ?? 0) - promoNow());
      setRemaining(Math.ceil(left / 1000));
      if (left)
        handle = window.setTimeout(
          update,
          visible ? left % 1000 || 1000 : Math.min(left, 2147483647),
        );
    }
    const observer =
      window.IntersectionObserver &&
      new IntersectionObserver(([entry]) => {
        visible = !!entry?.isIntersecting;
        update();
      });
    observer?.observe(box.current!);
    document.addEventListener("visibilitychange", update);
    window.addEventListener("pageshow", update);
    update();
    return () => {
      window.clearTimeout(handle);
      observer?.disconnect();
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("pageshow", update);
    };
  }, [campaignDeadline, promoNow]);
  const days = Math.floor(remaining / 86400);
  const unit = new Intl.PluralRules(locale === "ua" ? "uk" : "en").select(days);
  const parts = [
    days,
    Math.floor(remaining / 3600) % 24,
    Math.floor(remaining / 60) % 60,
    remaining % 60,
  ];
  const labels = [
    t(
      unit === "one"
        ? "promoSet.day"
        : unit === "few"
          ? "promoSet.daysFew"
          : "promoSet.days",
    ),
    t("promoSet.hours"),
    t("promoSet.minutes"),
    t("promoSet.seconds"),
  ];
  return (
    <div ref={box} className={s.clock} data-ended={!remaining || undefined}>
      {remaining ? (
        <>
          <span>{t("promoSet.remaining")}</span>
          <div role="timer">
            {parts.map((value, i) => (
              <span key={i}>
                <b>{String(value).padStart(2, "0")}</b> {labels[i]}
              </span>
            ))}
          </div>
        </>
      ) : (
        <strong>{t("promoSet.ended")}</strong>
      )}
    </div>
  );
}

export function PromoPanel({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const slot = ref.current!;
    const panel = slot.firstElementChild as HTMLElement;
    const mobile = matchMedia("(max-width: 640px)");
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const viewport = window.visualViewport;
    let frame = 0;
    function align() {
      frame = 0;
      if (!mobile.matches) {
        slot.removeAttribute("data-inline");
        panel.style.removeProperty("--dock-left");
        document.body.style.removeProperty("--purchase-height");
        return;
      }
      const rect = slot.getBoundingClientRect();
      const bottom =
        viewport && viewport.scale === 1
          ? viewport.height + viewport.offsetTop
          : window.innerHeight;
      const style = getComputedStyle(slot);
      const distance =
        rect.top +
        parseFloat(style.minHeight) +
        parseFloat(style.paddingBottom) -
        bottom;
      slot.toggleAttribute("data-inline", distance <= 0);
      const progress = reduced.matches ? 0 : Math.max(0, 1 - distance / 92);
      const left = 16 + (rect.left - 16) * Math.min(1, progress);
      panel.style.setProperty("--dock-left", left + "px");
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(align);
    }
    const observer = new ResizeObserver(() => {
      if (mobile.matches)
        document.body.style.setProperty(
          "--purchase-height",
          panel.offsetHeight + "px",
        );
      schedule();
    });
    observer.observe(panel, { box: "border-box" });
    observer.observe(slot.closest("article")!);
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    window.addEventListener("pageshow", schedule);
    viewport?.addEventListener("resize", schedule);
    align();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("pageshow", schedule);
      viewport?.removeEventListener("resize", schedule);
      document.body.style.removeProperty("--purchase-height");
    };
  }, []);
  return (
    <div className={s.slot} ref={ref}>
      <div className={s.panel + " pp-purchase"}>{children}</div>
    </div>
  );
}
