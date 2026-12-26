"use client";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { Position } from "@/content/promo-profiles";
import { useTranslator } from "@/i18n/client";
import s from "@/styles/storefront/christmas.module.css";

export function jarOpacity(index: number) {
  return "var(--jar-" + index + ", var(--other-jars, 1))";
}

export function ProfileImage({
  ids,
  positions,
  alt,
  detail,
  mode,
}: {
  ids: string[];
  positions: Position[];
  alt: string;
  detail: boolean;
  mode?: "thumb" | "display" | "zoom";
}) {
  const root = useRef<HTMLSpanElement>(null);
  const t = useTranslator();
  const [visible, setVisible] = useState(detail);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const node = root.current;
    if (!node || visible) return;
    if (!window.IntersectionObserver) {
      const frame = requestAnimationFrame(() => setVisible(true));
      return () => cancelAnimationFrame(frame);
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "80px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [visible]);
  if (failed && !mode)
    return (
      <span role="status" className={s.unavailable}>
        {t("photo.unavailable")}
      </span>
    );
  return (
    <span
      ref={root}
      className={s.side}
      role="img"
      aria-label={alt}
      onErrorCapture={mode ? undefined : () => setFailed(true)}
    >
      {visible &&
        positions.map(([id, x, foot, width, turn], i) => {
          const detailPhoto =
            id === "premium-50"
              ? "/assets/img/prod/premium/detail-50g.webp"
              : id === "sterlet-100"
                ? "/assets/img/prod/sterlet/detail-100g.webp"
                : undefined;
          const pair = id === "premium-100" || id === "hybrid-100";
          const base = "/assets/img/promo-sets/" + id + "-";
          const max = id === "trout-100" ? 585 : 720;
          const img = (
            <img
              ref={(image) => {
                if (
                  !mode &&
                  image?.complete &&
                  image.currentSrc &&
                  image.naturalWidth === 0
                )
                  setFailed(true);
              }}
              alt=""
              className={pair ? s.source : undefined}
              src={detailPhoto ?? base + "320.webp"}
              srcSet={
                detailPhoto
                  ? undefined
                  : base + "320.webp 320w, " + base + max + ".webp " + max + "w"
              }
              sizes={
                mode === "zoom"
                  ? max + "px"
                  : mode === "thumb"
                    ? Math.ceil(width) + "px"
                    : mode
                      ? "(max-width: 760px) min(" +
                        Math.ceil(width * 0.95) +
                        "vw, " +
                        Math.ceil(width * 3.5) +
                        "px), min(" +
                        Math.ceil(width * 0.4) +
                        "vw, " +
                        Math.ceil(width * 5.1) +
                        "px)"
                      : "(max-width: 760px) 130px, (max-width: 1180px) 150px, 145px"
              }
              draggable={false}
              fetchPriority={
                mode === "display" ? "high" : detail ? "auto" : "low"
              }
              decoding="async"
            />
          );
          return (
            <span
              key={i}
              className={s.vessel}
              data-pack={id}
              data-item={ids.indexOf(id)}
              style={
                {
                  opacity: jarOpacity(ids.indexOf(id)),
                  width: width + "%",
                  left: x + "%",
                  bottom: 100 - foot + "%",
                  "--turn": turn ? turn + "deg" : undefined,
                } as CSSProperties
              }
            >
              <span
                className={detailPhoto ? s.detailCrop : pair ? s.pair : s.jar}
              >
                {img}
                {turn !== undefined && <span className={s.lidFace}>{img}</span>}
              </span>
            </span>
          );
        })}
    </span>
  );
}
