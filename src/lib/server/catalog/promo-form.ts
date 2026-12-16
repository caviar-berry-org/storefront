import "server-only";

import { layouts, promoServingPhotos } from "@/content/promo-profiles";
import {
  headingText,
  isPromoDate,
  promoCopyFields,
  promoHeadingParts,
  promoLocales,
  validPromoCampaign,
  type PromoCampaign,
  type PromoHeading,
} from "@/domain/promo-campaign";
import { validCatalogId } from "@/domain/managed-catalog";
import {
  promoItemLimit,
  promoGalleryLimit,
  type PromoSetData,
} from "@/domain/promo-sets";
import {
  CatalogFieldError,
  image,
  integer,
  localized,
  price,
  text,
} from "./form-fields";

export function promoCampaignInput(
  form: FormData,
  id: string,
  revision: number,
): PromoCampaign {
  const startsOn = text(form, "startsOn", 10);
  const endsOn = text(form, "endsOn", 10);
  if (!isPromoDate(startsOn)) throw new CatalogFieldError("startsOn");
  if (!isPromoDate(endsOn) || endsOn < startsOn)
    throw new CatalogFieldError("endsOn");
  const title = Object.fromEntries(
    promoLocales.map((locale) => {
      const heading = Object.fromEntries(
        promoHeadingParts.map((part) => [
          part,
          text(form, `title.${locale}.${part}`, 70, false),
        ]),
      ) as PromoHeading;
      if (!headingText(heading))
        throw new CatalogFieldError(`title.${locale}.before`);
      return [locale, heading];
    }),
  ) as PromoCampaign["title"];
  const copy = Object.fromEntries(
    promoCopyFields.map((field) => [
      field,
      {
        ua: text(
          form,
          field + ".ua",
          field === "description" ? 500 : 140,
          false,
        ),
        en: text(
          form,
          field + ".en",
          field === "description" ? 500 : 140,
          false,
        ),
      },
    ]),
  ) as Pick<PromoCampaign, (typeof promoCopyFields)[number]>;
  const record = {
    ...copy,
    id,
    title,
    revision,
    startsOn,
    endsOn,
    published: form.get("published") === "on",
    winterDecor: form.get("winterDecor") === "on",
  };
  if (!validPromoCampaign(record)) throw new CatalogFieldError("startsOn");
  return record;
}

export function promoOfferInput(
  form: FormData,
  campaignId: string,
): PromoSetData {
  const name = localized(form, "name", 90);
  const priceMinor = price(form, "price");
  const regularPriceMinor = price(form, "regularPrice");
  if (regularPriceMinor <= priceMinor)
    throw new CatalogFieldError("regularPrice");
  const gift = {
    ua: text(form, "gift.ua", 180, false),
    en: text(form, "gift.en", 180, false),
  };
  if (Boolean(gift.ua) !== Boolean(gift.en))
    throw new CatalogFieldError(gift.ua ? "gift.en" : "gift.ua");
  const seen = new Set<string>();
  const items = Array.from(
    { length: integer(form, "itemCount", 0, promoItemLimit) },
    (_, index) => {
      const field = `items.${index}.variantId`;
      const variantId = text(form, field, 100);
      if (!validCatalogId(variantId) || seen.has(variantId))
        throw new CatalogFieldError(field);
      seen.add(variantId);
      return {
        variantId,
        quantity: integer(form, `items.${index}.quantity`, 1, 99),
      };
    },
  );
  const profileId = text(form, "profileId", 100, false);
  if (profileId && !Object.hasOwn(layouts, profileId))
    throw new CatalogFieldError("profileId");
  const builtIn = new Set<string>(["profile", "top", ...promoServingPhotos]);
  const gallery = Array.from(
    { length: integer(form, "photoCount", 0, promoGalleryLimit) },
    (_, index) => {
      const field = `gallery.${index}.kind`;
      const key = text(form, field, 100);
      const src = key === "own" ? image(form, `gallery.${index}.src`) : "";
      if (!src && !builtIn.delete(key)) throw new CatalogFieldError(field);
      return {
        key: src ? `photo-${index + 1}` : key,
        ...(src && { src }),
        alt: localized(form, `gallery.${index}.alt`, 180),
      };
    },
  );
  return {
    campaignId,
    name,
    ...(form.get("manualOutOfStock") === "on" && { manualOutOfStock: true }),
    priceMinor,
    regularPriceMinor,
    items,
    gallery,
    ...(profileId && { profileId }),
    ...(gift.ua && { gift }),
  };
}
