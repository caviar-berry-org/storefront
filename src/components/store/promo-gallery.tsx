"use client";
import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useTranslator } from "@/i18n/client";
import { Lightbox } from "./lightbox";
import { Frame, Thumbnail, type GalleryData } from "./promo-slide";
import s from "@/styles/storefront/promo-gallery.module.css";

type Choice = { index: number; attempt: number };
function Stage({
  data,
  chosen,
  mode,
  onShown,
  style,
  badge,
}: {
  data: GalleryData;
  chosen: number;
  mode: "display" | "zoom";
  onShown?: (index: number) => void;
  style?: CSSProperties;
  badge?: ReactNode;
}) {
  const t = useTranslator();
  const [shown, setShown] = useState<Choice | null>(null);
  const [previous, setPrevious] = useState<Choice | null>(null);
  const [failure, setFailure] = useState<Choice | null>(null);
  const [attempt, setAttempt] = useState(0);
  const target = shown?.index === chosen ? shown : { index: chosen, attempt };
  const failed =
    failure?.index === chosen && failure.attempt === target.attempt;
  const pending = shown?.index !== chosen && !failed;
  // Finish the current fade before decoding only the latest selection.
  const frames =
    shown && previous
      ? [previous, shown]
      : shown && shown.index !== chosen
        ? [shown, target]
        : [target];
  return (
    <>
      <span className={s.canvas} style={style} aria-busy={pending}>
        {frames.map((frame) =>
          failed && frame.index === chosen ? null : (
            <Frame
              key={frame.index + "-" + frame.attempt}
              mode={mode}
              data={data}
              index={frame.index}
              hidden={!!shown && shown.index !== frame.index}
              leaving={frame === previous}
              onExit={() => setPrevious(null)}
              onReady={() => {
                if (frame.index === chosen && shown?.index !== chosen) {
                  setPrevious(shown);
                  setShown(frame);
                  setFailure(null);
                  onShown?.(chosen);
                }
              }}
              onError={() => {
                if (frame.index === chosen) {
                  setFailure(frame);
                  if (shown?.index === chosen) setShown(null);
                }
              }}
            />
          ),
        )}
      </span>
      {(!failed || shown) &&
        ["profile", "top"].includes(data.photos[shown?.index ?? chosen]!.key) &&
        badge}
      {failed && (
        <span role="status" className={s.failure}>
          {t("photo.unavailable")}{" "}
          <button
            type="button"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={() => {
              setFailure(null);
              setAttempt((n) => n + 1);
            }}
          >
            {t("promoSet.retry")}
          </button>
        </span>
      )}
    </>
  );
}

export function PromoGallery({
  data,
  badge,
  soldOut,
}: {
  data: GalleryData;
  badge: ReactNode;
  soldOut: boolean;
}) {
  const t = useTranslator();
  const total = data.photos.length;
  const [chosen, setChosen] = useState(0);
  const [shown, setShown] = useState<number | null>(null);
  const [zoom, setZoom] = useState<number | null>(null);
  const lastZoom = useRef(0);
  const swiped = useRef(false);
  const start = useRef<{ x: number; y: number } | null>(null);
  const display = useRef<HTMLButtonElement>(null);
  const move = (by: number) => setChosen((n) => (n + by + total) % total);
  return (
    <div
      className={s.showcase}
      role="region"
      aria-label={t("promoSet.gallery")}
    >
      <div className={s.display}>
        {soldOut && badge}
        <Stage
          data={data}
          chosen={chosen}
          mode="display"
          badge={soldOut ? null : badge}
          onShown={setShown}
        />
        <button
          type="button"
          className={s.openZoom}
          ref={display}
          aria-haspopup="dialog"
          disabled={shown === null}
          aria-label={t("gallery.text1", {
            value1: data.photos[shown ?? chosen]!.alt,
          })}
          onKeyDown={(event) => {
            if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
              event.preventDefault();
              move(event.key === "ArrowLeft" ? -1 : 1);
            }
          }}
          onPointerDown={(e) => {
            swiped.current = false;
            start.current =
              e.isPrimary && e.button === 0
                ? { x: e.clientX, y: e.clientY }
                : null;
            if (start.current) e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerCancel={() => {
            start.current = null;
          }}
          onPointerUp={(e) => {
            const origin = start.current;
            start.current = null;
            if (!origin) return;
            const dx = e.clientX - origin.x,
              dy = e.clientY - origin.y;
            if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.4)
              move(dx < 0 ? 1 : -1);
            if (Math.max(Math.abs(dx), Math.abs(dy)) > 12) {
              swiped.current = true;
            }
          }}
          onClick={(event) => {
            if (shown === null || (event.detail && swiped.current)) return;
            event.currentTarget.focus({ preventScroll: true });
            lastZoom.current = shown;
            setZoom(shown);
          }}
        />
      </div>
      {total > 1 && (
        <div className={s.strip}>
          {data.photos.map(({ alt }, index) => (
            <button
              key={index}
              type="button"
              aria-label={alt}
              aria-pressed={chosen === index}
              onClick={() => setChosen(index)}
            >
              <Thumbnail data={data} index={index} />
            </button>
          ))}
        </div>
      )}
      {zoom !== null && (
        <Lightbox
          photos={data.photos.map((p) => ({ src: p.key, alt: p.alt }))}
          initial={zoom}
          onClose={() => {
            setChosen(lastZoom.current);
            setZoom(null);
            display.current?.focus({ preventScroll: true });
          }}
          renderFrame={(index, style) => (
            <div className={s.zoom}>
              <Stage
                data={data}
                chosen={index}
                mode="zoom"
                style={style}
                onShown={(n) => {
                  lastZoom.current = n;
                }}
              />
            </div>
          )}
        />
      )}
    </div>
  );
}
