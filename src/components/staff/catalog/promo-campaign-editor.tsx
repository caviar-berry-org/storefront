"use client";

import { savePromoCampaignAction } from "@/app/(staff)/admin/products/promo-sets/actions";
import {
  promoCopyFields,
  promoHeadingParts,
  type PromoCampaign,
} from "@/domain/promo-campaign";
import { locales } from "@/i18n/routing";
import { promoStaffCopy as copy } from "@/i18n/promo-staff-uk";
import { catalogStaffCopy as catalog } from "@/i18n/catalog-staff-uk";
import { StaffLanguage } from "../staff-language";
import { CatalogEditorForm } from "./catalog-editor-form";
import { CatalogGroup } from "./catalog-group";
import { CatalogText } from "./catalog-text";
import { PromoCopyFields } from "./promo-copy-fields";
import styles from "./catalog.module.css";

export function PromoCampaignEditor({
  campaign,
  back,
}: {
  campaign: PromoCampaign;
  back: string;
}) {
  return (
    <CatalogEditorForm
      back={back}
      save={(form) => savePromoCampaignAction(campaign.revision, form)}
      confirm={(form) => {
        const published = form.get("published") === "on";
        if (published !== campaign.published)
          return published
            ? { title: copy.openTitle, body: copy.openBody, label: copy.enable }
            : {
                title: copy.closeTitle,
                body: copy.closeBody,
                label: copy.inactive,
              };
        return published
          ? {
              title: copy.changeCampaign,
              body: copy.changeCampaignBody,
              label: catalog.save,
            }
          : null;
      }}
    >
      {(error) => (
        <>
          <CatalogGroup title={copy.campaign}>
            <div className={styles.pair}>
              <CatalogText
                name="startsOn"
                label={copy.start}
                type="date"
                value={campaign.startsOn}
                required
                limit={10}
                error={error("startsOn")}
              />
              <CatalogText
                name="endsOn"
                label={copy.end}
                type="date"
                value={campaign.endsOn}
                required
                limit={10}
                error={error("endsOn")}
              />
            </div>
            <label>
              <input
                type="checkbox"
                name="published"
                defaultChecked={campaign.published}
              />{" "}
              {copy.enable}
            </label>
            <label>
              <input
                type="checkbox"
                name="winterDecor"
                defaultChecked={campaign.winterDecor}
              />{" "}
              {copy.decor}
            </label>
          </CatalogGroup>
          <CatalogGroup title="Заголовок">
            {locales.map((locale) => (
              <fieldset key={locale} className={styles.group}>
                <legend>
                  <StaffLanguage locale={locale} />
                </legend>
                {promoHeadingParts.map((part) => {
                  const name = `title.${locale}.${part}`;
                  return (
                    <CatalogText
                      key={part}
                      name={name}
                      label={copy.titleParts[part]}
                      value={campaign.title[locale][part]}
                      limit={70}
                      error={error(name)}
                    />
                  );
                })}
              </fieldset>
            ))}
          </CatalogGroup>
          <CatalogGroup title="Тексти">
            {promoCopyFields.map((key) => (
              <PromoCopyFields
                key={key}
                name={key}
                label={copy.copy[key]}
                value={campaign[key]}
                area={key === "description"}
                limit={key === "description" ? 500 : 140}
                error={error}
              />
            ))}
          </CatalogGroup>
        </>
      )}
    </CatalogEditorForm>
  );
}
