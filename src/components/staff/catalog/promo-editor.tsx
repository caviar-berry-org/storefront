"use client";

import { savePromoSetAction } from "@/app/(staff)/admin/products/promo-sets/actions";
import type { CatalogRecord } from "@/domain/managed-catalog";
import type { PromoInventoryPack } from "@/domain/promo-sets";
import { promoStaffCopy as copy } from "@/i18n/promo-staff-uk";
import { catalogStaffCopy as catalog } from "@/i18n/catalog-staff-uk";
import { CatalogEditorForm } from "./catalog-editor-form";
import { CatalogGroup } from "./catalog-group";
import { CatalogText } from "./catalog-text";
import { PromoCopyFields } from "./promo-copy-fields";
import { PromoComposition } from "./promo-composition";
import { PromoGalleryFields } from "./promo-gallery-fields";
import {
  AvailabilityField,
  availabilityConfirmation,
} from "./availability-field";
import styles from "./catalog.module.css";

export function PromoEditor({
  record,
  packs,
  back,
}: {
  record?: CatalogRecord<"promo-sets">;
  packs: PromoInventoryPack[];
  back: string;
}) {
  const data = record?.data;
  const defaultProfile =
    data?.gallery[0]?.key === "profile"
      ? (data.profileId ?? record?.id)
      : undefined;
  return (
    <CatalogEditorForm
      back={back}
      save={(form) =>
        savePromoSetAction(record?.id ?? null, record?.revision ?? 0, form)
      }
      confirm={(form) => {
        const visible = form.get("published") === "on";
        if (visible !== Boolean(record?.published))
          return visible
            ? {
                title: copy.publishTitle,
                body: copy.publishBody,
                label: catalog.publishConfirmSave,
              }
            : {
                title: copy.hideTitle,
                body: copy.hideBody,
                label: catalog.unpublishConfirmSave,
              };
        if (
          visible &&
          form.has("manualOutOfStock") !== Boolean(data?.manualOutOfStock)
        )
          return availabilityConfirmation;
        return visible
          ? {
              title: copy.changeOffer,
              body: copy.changeOfferBody,
              label: catalog.save,
            }
          : null;
      }}
    >
      {(error) => (
        <>
          <CatalogGroup
            title={copy.name}
            help="Звичайна ціна має бути вищою за акційну."
          >
            <PromoCopyFields
              name="name"
              label={copy.name}
              value={data?.name}
              limit={90}
              required
              error={error}
            />
            <div className={styles.pair}>
              <CatalogText
                name="regularPrice"
                label={copy.regularPrice}
                value={data && data.regularPriceMinor / 100}
                limit={10}
                inputMode="decimal"
                pattern="[0-9]{1,7}([.,][0-9]{1,2})?"
                required
                error={error("regularPrice")}
              />
              <CatalogText
                name="price"
                label={copy.price}
                value={data && data.priceMinor / 100}
                limit={10}
                inputMode="decimal"
                pattern="[0-9]{1,7}([.,][0-9]{1,2})?"
                required
                error={error("price")}
              />
            </div>
            <PromoCopyFields
              name="gift"
              label={copy.gift}
              value={data?.gift}
              limit={180}
              error={error}
            />
          </CatalogGroup>
          <PromoComposition initial={data?.items} packs={packs} error={error} />
          <PromoGalleryFields
            initial={data?.gallery}
            defaultProfile={defaultProfile}
            error={error}
          />
          <CatalogGroup title={catalog.publication}>
            <AvailabilityField
              kind="promo-sets"
              checked={data?.manualOutOfStock}
            />
            <label>
              <input
                type="checkbox"
                name="published"
                defaultChecked={record?.published}
              />{" "}
              {copy.visible}
            </label>
          </CatalogGroup>
        </>
      )}
    </CatalogEditorForm>
  );
}
