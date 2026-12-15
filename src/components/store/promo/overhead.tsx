import media from "@/content/catalog-media.json";
import shared from "@/styles/storefront/christmas.module.css";
import type { Position } from "@/content/promo-profiles";
import { jarOpacity } from "../promo-profile-image";
import s from "@/styles/storefront/promo-overhead.module.css";

export function Overhead({
  positions,
  ids,
  alt,
  mode,
}: {
  positions: Position[];
  ids: string[];
  alt: string;
  mode: "thumb" | "display" | "zoom" | "card";
}) {
  return (
    <span data-overhead-photo="" className={s.top} role="img" aria-label={alt}>
      {positions.map(([id, x, y, width, turn], i) => {
        const kind = turn === undefined ? "body" : "lid";
        const product = id.slice(0, id.lastIndexOf("-"));
        const size =
          mode === "card"
            ? Math.ceil(width * 3.2) + "px"
            : mode === "thumb"
              ? "60px"
              : mode === "zoom"
                ? "960px"
                : `(max-width:760px) min(${Math.ceil(width * 0.95)}vw, ${Math.ceil(width * 3.5)}px), min(${Math.ceil(width * 0.4)}vw, ${Math.ceil(width * 5.1)}px)`;
        const asset =
          media[
            `/assets/img/catalog/${product}-${kind}.webp` as keyof typeof media
          ];
        return (
          <img
            key={i}
            src={asset.fallback}
            srcSet={asset.srcSet}
            decoding="async"
            data-item={ids.indexOf(id)}
            alt=""
            loading="eager"
            draggable={false}
            sizes={size}
            className={
              shared.overheadJar +
              " " +
              (turn === undefined ? s.open : s.closed)
            }
            style={{
              opacity: jarOpacity(ids.indexOf(id)),
              left: x + "%",
              top: y + "%",
              width: width + "%",
              padding: turn === undefined ? 0 : width * 0.053 + "%",
              transform: `translate(-50%,-50%) rotate(${turn ?? 0}deg)`,
            }}
          />
        );
      })}
    </span>
  );
}
