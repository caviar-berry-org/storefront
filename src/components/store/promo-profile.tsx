import type { PromoSetView } from "@/domain/promo-sets";
import { ProfileImage } from "./promo-profile-image";
import s from "@/styles/storefront/christmas.module.css";

export type Position = [
  pack: string,
  x: number,
  foot: number,
  width: number,
  turn?: number,
];
const layouts: Record<string, Position[]> = {
  christmas: [
    ["trout-200", 50, 65, 48],
    ["sterlet-50", 29, 84.5, 41],
    ["hybrid-50", 70, 85.5, 41],
  ],
  "anti-stress": [
    ["trout-200", 28, 64.4, 44],
    ["trout-200", 72, 64.4, 44],
    ["hybrid-100", 32, 85, 35.5],
    ["sterlet-50", 68, 86, 35],
  ],
  "big-boss": [
    ["trout-500", 27, 67, 46],
    ["trout-500", 73, 67, 46],
    ["premium-100", 20.5, 82.4, 35],
    ["hybrid-100", 79.5, 81.7, 35.1],
    ["sterlet-50", 50, 87.8, 30.5],
  ],
  "good-company": [
    ["trout-500", 32.8, 50, 34],
    ["trout-500", 67.2, 50, 34, 19],
    ["trout-200", 23, 63, 26.5, -13],
    ["trout-200", 50, 64, 26.5],
    ["trout-200", 77, 63, 26.5],
    ["trout-200", 13.5, 75, 26.5],
    ["trout-200", 86.5, 75, 26.5, 27],
    ["trout-100", 39.5, 77, 20.8],
    ["trout-100", 60.5, 77, 20.8],
    ["trout-100", 27.7, 88.5, 21.6, 15],
    ["trout-100", 72.3, 88.5, 21.6],
    ["trout-100", 50, 90, 21.6],
  ],
};

export function matchesProfile(set: PromoSetView) {
  const layout = layouts[set.id];
  return (
    Array.isArray(layout) &&
    layout.length === set.jars &&
    set.items.every(
      (item) =>
        layout.filter(([id]) => item.variantId === id).length ===
          item.quantity &&
        item.variantId === item.productId + "-" + item.weightGrams,
    ) &&
    set.gallery[0]?.key === "profile"
  );
}

export function ProfileClips() {
  return (
    <svg aria-hidden="true" width="0" height="0" className={s.clips}>
      <defs>
        <clipPath id="promo-premium" clipPathUnits="objectBoundingBox">
          <path
            transform="scale(.002631578947 .002192982456) translate(-155 -56)"
            d="M162 177 C162 119 245 66 346 66 C447 66 527 112 527 171 Q527 229 504 265 L502 397 C502 450 434 497 351 497 C268 497 205 458 202 407 L191 270 Q162 240 162 177Z"
          />
        </clipPath>
        <clipPath id="promo-hybrid" clipPathUnits="objectBoundingBox">
          <path
            transform="scale(.002631578947 .002192982456) translate(-530 -56)"
            d="M538 177 C538 119 618 72 720 72 C822 72 901 123 901 180 Q902 233 875 271 L868 404 C865 464 803 505 720 505 C633 505 568 459 566 411 L563 272 Q537 242 537 177Z"
          />
        </clipPath>
      </defs>
    </svg>
  );
}
export function PromoProfile({
  set,
  detail = false,
}: {
  set: PromoSetView;
  detail?: boolean;
}) {
  return (
    <ProfileImage
      key={set.id}
      alt={set.gallery[0]!.alt}
      ids={set.items.map((item) => item.variantId)}
      positions={layouts[set.id]!}
      detail={detail}
    />
  );
}
