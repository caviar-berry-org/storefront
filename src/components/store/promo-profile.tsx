import type { PromoSetView } from "@/domain/promo-sets";
import { ProfileImage } from "./promo-profile-image";
import s from "@/styles/storefront/christmas.module.css";

import { layouts } from "@/content/promo-profiles";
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
      positions={layouts[set.profileId]!}
      detail={detail}
    />
  );
}
