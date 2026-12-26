import { promoPositions } from "@/content/promo-profiles";
import { ProfileClips } from "@/components/store/promo-profile";
import { ProfileImage } from "@/components/store/promo-profile-image";
import { Overhead } from "@/components/store/promo/overhead";
import type { PromoSetData } from "@/domain/promo-sets";
import { promoStaffCopy as copy } from "@/i18n/promo-staff-uk";
import styles from "./catalog.module.css";

export function PromoPreview({ items }: { items: PromoSetData["items"] }) {
  if (!items.length || items.some((item) => !item.variantId || !item.quantity))
    return null;
  const positions = promoPositions({ items, profileId: "auto" });
  if (!positions)
    return <p className={styles.muted}>{copy.previewUnavailable}</p>;
  const ids = items.map((item) => item.variantId);
  return (
    <div>
      <strong>{copy.preview}</strong>
      <ProfileClips />
      <div className={styles.promoPreview}>
        <div>
          <ProfileImage
            key={ids.join()}
            ids={ids}
            positions={positions.profile}
            detail
            alt={copy.profileShot}
          />
        </div>
        <div>
          <Overhead
            ids={ids}
            positions={positions.top}
            mode="card"
            alt={copy.overhead}
          />
        </div>
      </div>
    </div>
  );
}
