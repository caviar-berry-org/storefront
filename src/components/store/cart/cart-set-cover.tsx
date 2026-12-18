import { useState } from "react";
import { layouts } from "@/content/promo-profiles";
import type { CartSet } from "@/domain/cart";
import { Photo } from "@/components/ui/photo";
import { ProfileImage } from "../promo-profile-image";

export function CartSetCover({ set }: { set: CartSet }) {
  const [failed, setFailed] = useState(false);
  const photo = set.cover;
  const positions = set.profileId && layouts[set.profileId];
  if (!failed && photo?.src)
    return (
      <Photo
        src={photo.src}
        alt={photo.alt}
        sizes="80px"
        onError={() => setFailed(true)}
      />
    );
  if (!failed && positions)
    return (
      <span className="ci-set-profile" onErrorCapture={() => setFailed(true)}>
        <ProfileImage
          ids={set.items.map((item) => item.variantId)}
          positions={positions}
          alt={photo?.alt ?? set.name}
          detail
          mode="thumb"
        />
      </span>
    );
  return (
    <svg
      width="40"
      height="40"
      viewBox="0 0 32 32"
      fill="none"
      stroke="currentColor"
      aria-hidden="true"
    >
      <path d="M3 10h26v5H3zM5 15v13h22V15M16 10v18M16 10C3 11 6 -3 16 10C26 -3 29 11 16 10Z" />
    </svg>
  );
}
