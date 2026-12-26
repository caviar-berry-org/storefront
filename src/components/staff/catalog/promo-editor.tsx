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
import { PromoExtras } from "./promo-extras";
import { PromoComposition } from "./promo-composition";
import { PromoGalleryFields } from "./promo-gallery-fields";
import {
  CatalogAvailability,
  availabilityConfirmation,
} from "./availability-field";
import styles from "./catalog.module.css";

export function PromoEditor({
  record,
  template,
  packs,
  back,
}: {
  record?: CatalogRecord<"promo-sets">;
  template?: CatalogRecord<"promo-sets">["data"];
  packs: PromoInventoryPack[];
  back: string;
}) {
  const data = record?.data ?? template;
  return (
    <CatalogEditorForm
      back={back}
      successHref={template ? () => "/admin/products/promo-sets" : undefined}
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
          {template && <p className={styles.muted}>{copy.duplicateHelp}</p>}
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
            <PromoCopyFields
              name="slogan"
              label={copy.slogan}
              value={data?.slogan}
              limit={140}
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
          </CatalogGroup>
          <PromoComposition initial={data?.items} packs={packs} error={error} />
          <PromoExtras data={data} error={error} />
          <PromoGalleryFields initial={data?.gallery} error={error} />
          <CatalogAvailability
            kind="promo-sets"
            data={record?.data}
            published={record?.published}
            error={error("expectedRestockOn")}
            visibilityLabel={copy.visible}
          />
        </>
      )}
    </CatalogEditorForm>
  );
}
