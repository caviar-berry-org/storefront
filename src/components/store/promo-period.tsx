"use client";
import { useEffect, useState, useRef, type ReactNode } from "react";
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
  useEffect(() => {
    const panel = ref.current!;
    const measure = () =>
      document.body.style.setProperty(
        "--purchase-height",
        panel.getBoundingClientRect().height + "px",
      );
    const observer = new ResizeObserver(measure);
    observer.observe(panel, { box: "border-box" });
    measure();

    const main = panel.closest("main");
    const nav = main?.querySelector("." + s.nav);
    const lowerSections = new Set<Element>();
    let atTop = false;
    const sections = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.target === nav) atTop = entry.intersectionRatio === 1;
          else if (entry.isIntersecting) lowerSections.add(entry.target);
          else lowerSections.delete(entry.target);
        }
        panel.toggleAttribute(
          "data-past-set",
          !atTop && lowerSections.size > 0,
        );
      },
      { threshold: [0, 1] },
    );
    const related = main?.querySelector("." + s.related);
    const footer = document.querySelector("footer[data-block=footer]");
    for (const section of [nav, related, footer]) {
      if (section) sections.observe(section);
    }
    return () => {
      observer.disconnect();
      sections.disconnect();
      document.body.style.removeProperty("--purchase-height");
    };
  }, []);
  return (
    <div className={s.panel + " pp-purchase"} ref={ref}>
      {children}
    </div>
  );
}
