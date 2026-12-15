"use client";
import { useContext, useEffect, useRef } from "react";
import { PromoWinterPhase, winterPhaseAllows } from "./entrance";
import type { Effect } from "./winter-scene";
import s from "@/styles/storefront/promo-winter.module.css";

export function Winter({ effect }: { effect: Effect }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const enabled = winterPhaseAllows(effect, useContext(PromoWinterPhase));
  useEffect(() => {
    if (!enabled) return;
    const canvas = ref.current!;
    if (!window.IntersectionObserver || !window.ResizeObserver) return;
    const root = document.documentElement;
    let disposed = false,
      shown = false,
      frame = 0,
      prev = 0,
      time = 0;
    let draw: ((time: number) => void) | undefined;
    let loading = false;
    const reduced = () =>
      root.classList.contains("rm") || root.classList.contains("static");
    const paused = () =>
      !shown || document.hidden || root.classList.contains("lock");
    function tick(now: number) {
      if (now - prev >= 32) {
        time += Math.min(64, now - prev) / 1000;
        prev = now;
        draw?.(time);
      }
      frame = requestAnimationFrame(tick);
    }
    function refresh() {
      cancelAnimationFrame(frame);
      if (paused()) return;
      if (!draw) {
        if (loading) return;
        loading = true;
        void import("./winter-scene")
          .then(({ scene }) => {
            if (disposed) return;
            draw = scene(canvas, effect);
            if (draw) refresh();
          })
          .catch(() => {
            loading = false;
          });
        return;
      }
      draw(time);
      if (!canvas.hasAttribute("data-painted"))
        canvas.setAttribute("data-painted", "");
      prev = performance.now();
      if (!reduced()) frame = requestAnimationFrame(tick);
    }
    const visibility = new IntersectionObserver(([entry]) => {
      shown = !!entry?.isIntersecting;
      refresh();
    });
    visibility.observe(canvas);
    const size = new ResizeObserver(refresh);
    size.observe(canvas);
    const mode = new MutationObserver(refresh);
    mode.observe(root, { attributes: true, attributeFilter: ["class"] });
    document.addEventListener("visibilitychange", refresh);
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      visibility.disconnect();
      size.disconnect();
      mode.disconnect();
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [effect, enabled]);
  const canvas = (
    <canvas
      ref={ref}
      data-winter-effect={effect}
      aria-hidden="true"
      className={s[effect]}
    />
  );
  return effect === "field" ? <div className={s.sky}>{canvas}</div> : canvas;
}
