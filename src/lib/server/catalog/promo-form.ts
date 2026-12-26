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
  promoExtraLimit,
  promoGalleryLimit,
  type PromoSetData,
} from "@/domain/promo-sets";
import {
  CatalogFieldError,
  availabilityInput,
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
  const slogan =
    text(form, "slogan.ua", 140, false) || text(form, "slogan.en", 140, false)
      ? localized(form, "slogan", 140)
      : undefined;
  const extras = Array.from(
    {
      length: form.has("extraCount")
        ? integer(form, "extraCount", 0, promoExtraLimit)
        : 0,
    },
    (_, index) => localized(form, `extras.${index}`, 180),
  );
  const featuredExtra = form.has("featuredExtra")
    ? integer(form, "featuredExtra", 0, extras.length - 1)
    : undefined;
  const gift =
    !form.has("extraCount") && (form.get("gift.ua") || form.get("gift.en"))
      ? localized(form, "gift", 180)
      : undefined;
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
  if (profileId && profileId !== "auto" && !Object.hasOwn(layouts, profileId))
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
    ...availabilityInput(form),
    priceMinor,
    regularPriceMinor,
    items,
    gallery,
    ...(profileId && { profileId }),
    ...(gift && { gift }),
    ...(slogan && { slogan }),
    ...(extras.length && { extras }),
    ...(featuredExtra !== undefined && { featuredExtra }),
  };
}
