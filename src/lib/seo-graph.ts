import { getTranslator } from "@/i18n";
import type { Locale } from "@/i18n/routing";
import { documentLanguage, localizedPath } from "@/i18n/routing";
import { contacts } from "@/content/contacts";
import { isTestProduct, type Product } from "@/domain/catalog";
import type { GiftView } from "@/domain/managed-catalog";
import {
  breadcrumbSchema,
  faqSchema,
  giftListSchema,
  organizationSchema,
  productSchema,
  websiteSchema,
  websiteId,
  type Schema,
} from "@/domain/structured-data";
import { giftPath, type giftListing } from "./gift-listing";
import { site } from "./metadata";

/** Questions and answers as the FAQ section renders them: text{n+1} answers paragraph{n}. */
const faqCount = 8;
const paidOrderDispatchMaxDays = 2;

export const brandName = "Ukrainian Caviar Berry";

function shippingServiceId(locale: Locale) {
  return `${site.url.origin}${localizedPath(locale, "")}#delivery`;
}

export function identityGraph(locale: Locale, shippingId?: string): Schema[] {
  const t = getTranslator(locale);
  const origin = site.url.origin;
  return [
    organizationSchema({
      origin,
      name: brandName,
      description: t("layout.description1"),
      logo: "/assets/img/social/logo-mark.png",
      email: contacts.email,
      phones: contacts.phones.map((phone) => phone.tel),
      social: Object.values(contacts.social),
      address: {
        street: contacts.address.street[locale],
        locality: contacts.address.locality[locale],
        country: contacts.address.country,
      },
      shipping: shippingId
        ? {
            id: shippingId,
            name: t("delivery.text2"),
            description: t("delivery.paragraph1"),
            dispatchMaxDays: paidOrderDispatchMaxDays,
          }
        : undefined,
    }),
    websiteSchema({
      origin,
      locale,
      path: localizedPath(locale, ""),
      name: brandName,
      description: t("layout.description1"),
    }),
  ];
}

export function homeGraph(
  locale: Locale,
  gifts: readonly GiftView[],
): Schema[] {
  const t = getTranslator(locale);
  const origin = site.url.origin;
  const pairs = Array.from({ length: faqCount }, (_, index) => {
    const question = t(`faq.text${index + 2}` as "faq.text2");
    const answer = t(`faq.paragraph${index + 1}` as "faq.paragraph1");
    return [question, answer] as const;
  }).filter(([question, answer]) => Boolean(question && answer));
  return [
    ...identityGraph(locale, shippingServiceId(locale)),
    ...(pairs.length ? [faqSchema(pairs)] : []),
    ...(gifts.length
      ? [
          giftListSchema({
            origin,
            path: `${localizedPath(locale, "")}#gifts`,
            name: t("header.text3"),
            gifts: gifts.map((gift) => ({
              path: localizedPath(locale, giftPath(gift.key)),
              name: gift.name,
              ...(gift.image && { image: gift.image }),
            })),
          }),
        ]
      : []),
  ];
}

export function giftGraph(
  locale: Locale,
  { path, title, description, image }: ReturnType<typeof giftListing>,
): Schema[] {
  const origin = site.url.origin;
  const localized = localizedPath(locale, path);
  const url = new URL(localized, origin).href;
  return [
    ...identityGraph(locale),
    {
      "@type": "ItemPage",
      "@id": url,
      name: title,
      description,
      url,
      inLanguage: documentLanguage(locale),
      isPartOf: { "@id": websiteId(origin, locale) },
      ...(image && { image: new URL(image, origin).href }),
    },
    breadcrumbSchema(origin, [
      { name: brandName, path: localizedPath(locale, "") },
      { name: title, path: localized },
    ]),
  ];
}

export function productGraph(locale: Locale, product: Product): Schema[] {
  const origin = site.url.origin;
  const path = localizedPath(locale, `/products/${product.slug}`);
  const shippingId = isTestProduct(product)
    ? undefined
    : shippingServiceId(locale);
  return [
    ...identityGraph(locale, shippingId),
    ...(shippingId
      ? [
          productSchema({
            origin,
            locale,
            product,
            path,
            shippingServiceId: shippingId,
          }),
        ]
      : []),
    breadcrumbSchema(origin, [
      { name: brandName, path: localizedPath(locale, "") },
      { name: product.name, path },
    ]),
  ];
}
