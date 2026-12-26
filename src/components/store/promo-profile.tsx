import type { PromoSetView } from "@/domain/promo-sets";
import { Photo } from "@/components/ui/photo";
import { ProfileImage } from "./promo-profile-image";
import s from "@/styles/storefront/christmas.module.css";
import { PromoAngle } from "./promo/angle";
import { promoPositions } from "@/content/promo-profiles";
export function ProfileClips() {
  return (
    <svg aria-hidden="true" width="0" height="0" className={s.clips}>
      <defs>
        <clipPath id="promo-sterlet-tall" clipPathUnits="objectBoundingBox">
          <path
            transform="scale(.002631578947 .002272727273) translate(-366 -248)"
            d="M377 327 L422 289 C464 262 510 252 559 252 C655 252 742 303 744 374 Q744 432 713 472 L707 585 C706 641 641 685 560 685 C482 685 418 645 413 590 L402 475 Q357 408 377 343Z"
          />
        </clipPath>
        <clipPath id="promo-premium-small" clipPathUnits="objectBoundingBox">
          <path
            transform="scale(.0019607843 .0016949153) translate(-380 -244)"
            d="M405 346 L465 300 C504 267 570 250 637 250 C773 250 886 331 886 444 Q887 518 850 565 L821 704 C803 770 728 826 627 826 C520 826 445 764 435 699 L421 573 C379 528 369 420 405 355Z"
          />
        </clipPath>
        <clipPath id="promo-premium" clipPathUnits="objectBoundingBox">
          <path
            transform="scale(.002631578947 .002192982456) translate(-155 -56)"
            d="M162 177 C162 119 245 66 350 64 C450 62 527 114 527 171 Q527 229 504 265 L502 397 C502 450 434 497 351 497 C268 497 205 458 202 407 L191 270 Q162 240 162 177Z"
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
export function PromoProfile({ set }: { set: PromoSetView }) {
  const cover = set.gallery[0]!;
  if (cover.src)
    return <Photo src={cover.src} alt={cover.alt} className={s.setPhoto} />;
  const positions = promoPositions(set);
  if (!positions) return null;
  const ids = set.items.map((item) => item.variantId);
  const profile = (
    <ProfileImage
      alt={set.gallery[0]!.alt}
      ids={ids}
      positions={positions.profile}
      detail={false}
    />
  );
  const top = set.gallery.find((photo) => photo.key === "top");
  return top ? (
    <PromoAngle ids={ids} positions={positions.top} alt={top.alt}>
      {profile}
    </PromoAngle>
  ) : (
    profile
  );
}
