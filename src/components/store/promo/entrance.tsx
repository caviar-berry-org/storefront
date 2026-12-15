"use client";

import {
  createContext,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
} from "react";
import type { Effect } from "./winter-scene";

const order: readonly Effect[] = ["spark", "lights", "snow"];
export const PromoWinterPhase = createContext(order.length);

export function PromoEntrance({
  winter,
  children,
  ...props
}: ComponentProps<"section"> & { winter: boolean }) {
  const ref = useRef<HTMLElement>(null);
  const [phase, setPhase] = useState(0);

  useEffect(() => {
    if (!winter) return;
    const section = ref.current!;
    const root = document.documentElement;
    const wide = matchMedia("(min-width: 1024px) and (orientation: landscape)");
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let stopped = false;
    let waiting = false;
    const visibleCards = new Set<Element>();
    let frame = 0;
    let timer = 0;
    let step = 0;
    let painted: MutationObserver | undefined;

    const inView = (element: Element) => {
      const rect = element.getBoundingClientRect();
      return rect.height > 0 && rect.top < innerHeight && rect.bottom > 0;
    };

    function advance() {
      painted?.disconnect();
      clearTimeout(timer);
      if (stopped || step === order.length) return;
      const canvas = section.querySelector(
        `[data-winter-effect="${order[step]}"]`,
      );
      step++;
      setPhase(step);
      if (step === order.length) {
        stop();
        return;
      }

      function finishFade() {
        if (!canvas?.hasAttribute("data-painted")) return;
        painted?.disconnect();
        clearTimeout(timer);
        timer = window.setTimeout(advance, 510);
      }

      if (canvas && inView(canvas) && !document.hidden) {
        painted = new MutationObserver(finishFade);
        painted.observe(canvas, { attributeFilter: ["data-painted"] });
        timer = window.setTimeout(advance, 1600);
        finishFade();
      } else timer = window.setTimeout(advance, 510);
    }

    const schedule = () => {
      if (frame || stopped || waiting || !visibleCards.size) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (document.hidden) return;
        const cards = [...visibleCards].filter(inView);
        if (!cards.length) return;
        const covers = cards.map((card) =>
          card.querySelector("[data-promo-cover]"),
        );
        const photos = covers.map((cover) =>
          Array.from(
            cover?.querySelectorAll<HTMLImageElement>(
              "img:not([data-overhead] img)",
            ) ?? [],
          ),
        );
        if (
          !cards.every(
            (card, index) =>
              card.classList.contains("b-in") &&
              (covers[index]?.querySelector('[role="status"]') ||
                (photos[index]?.length &&
                  photos[index]!.every((image) => image.complete))),
          )
        )
          return;

        waiting = true;
        observer?.disconnect();
        products.disconnect();
        const reveals = [
          ...cards,
          ...section.querySelectorAll("[data-promo-intro] .b-rv"),
        ].flatMap((item) => item.getAnimations?.() ?? []);
        void Promise.allSettled([
          ...reveals.map((animation) => animation.finished),
          ...photos
            .flat()
            .filter((image) => image.naturalWidth)
            .map((image) => image.decode()),
        ]).then(advance);
      });
    };

    function stop() {
      stopped = true;
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      observer?.disconnect();
      painted?.disconnect();
      products.disconnect();
      mode.disconnect();
      section.removeEventListener("load", schedule, true);
      section.removeEventListener("error", schedule, true);
      document.removeEventListener("visibilitychange", schedule);
      wide.removeEventListener("change", checkMode);
      reduced.removeEventListener("change", checkMode);
    }

    function checkMode() {
      if (
        wide.matches &&
        !reduced.matches &&
        !root.matches(".rm,.static") &&
        window.IntersectionObserver
      )
        return;
      stop();
      setPhase(order.length);
    }

    const observer = window.IntersectionObserver
      ? new IntersectionObserver(
          (entries) => {
            for (const entry of entries)
              if (entry.isIntersecting) visibleCards.add(entry.target);
              else visibleCards.delete(entry.target);
            schedule();
          },
          { rootMargin: "0px 0px -8% 0px" },
        )
      : undefined;
    const mode = new MutationObserver(checkMode);
    const products = new MutationObserver(schedule);
    checkMode();
    if (stopped) return;
    section
      .querySelectorAll("article[data-set]")
      .forEach((card) => observer?.observe(card));
    products.observe(section, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["class"],
    });
    mode.observe(root, { attributeFilter: ["class"] });
    section.addEventListener("load", schedule, true);
    section.addEventListener("error", schedule, true);
    document.addEventListener("visibilitychange", schedule);
    wide.addEventListener("change", checkMode);
    reduced.addEventListener("change", checkMode);
    return stop;
  }, [winter]);

  return (
    <PromoWinterPhase.Provider value={winter ? phase : order.length}>
      <section {...props} ref={ref}>
        {children}
      </section>
    </PromoWinterPhase.Provider>
  );
}

export function winterPhaseAllows(effect: Effect, phase: number) {
  return order.indexOf(effect) < phase;
}
