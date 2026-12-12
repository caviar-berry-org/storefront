import type { Product } from "./catalog.ts";
import { productCharacteristics } from "./product-characteristics.ts";
import { caviarBrand, productVariantListing } from "../lib/product-listing.ts";

/**
 * Builders for the schema.org graph. Pure on purpose: every fact comes in as an
 * argument, so the markup can be asserted in a test without a database, a
 * request or React.
 *
 * Scope note: this markup exists for search engines' rich results. It is *not*
 * how AI assistants read the catalogue — they were measured missing data that
 * lived only here — so nothing may be stated here that the page does not also
 * say in visible text.
 */
export type Schema = Record<string, unknown>;

const absolute = (origin: string, path: string) => new URL(path, origin).href;

export function organizationSchema(input: {
  origin: string;
  name: string;
  description: string;
  logo: string;
  email: string;
  phones: readonly string[];
  social: readonly string[];
  address: { street: string; locality: string; country: string };
  shipping?: {
    id: string;
    name: string;
    description: string;
    dispatchMaxDays: number;
  };
}): Schema {
  const { shipping } = input;
  return {
    "@type": "Organization",
    "@id": `${input.origin}/#organization`,
    name: input.name,
    description: input.description,
    url: `${input.origin}/`,
    logo: absolute(input.origin, input.logo),
    email: input.email,
    ...(input.phones.length && { telephone: [...input.phones] }),
    ...(input.social.length && { sameAs: [...input.social] }),
    contactPoint: input.phones.map((telephone) => ({
      "@type": "ContactPoint",
      contactType: "sales",
      telephone,
      email: input.email,
      areaServed: "UA",
      availableLanguage: ["uk", "en"],
    })),
    address: {
      "@type": "PostalAddress",
      streetAddress: input.address.street,
      addressLocality: input.address.locality,
      addressCountry: input.address.country,
    },
    ...(shipping && {
      hasShippingService: {
        "@type": "ShippingService",
        "@id": shipping.id,
        name: shipping.name,
        description: shipping.description,
        fulfillmentType: "https://schema.org/FulfillmentTypeDelivery",
        handlingTime: {
          "@type": "ServicePeriod",
          duration: {
            "@type": "QuantitativeValue",
            maxValue: shipping.dispatchMaxDays,
            unitCode: "DAY",
          },
        },
        shippingConditions: {
          "@type": "ShippingConditions",
          shippingDestination: {
            "@type": "DefinedRegion",
            addressCountry: "UA",
          },
        },
      },
    }),
  };
}

/** One edition per locale, so a single @id never carries two urls. */
export const websiteId = (origin: string, locale: "ua" | "en") =>
  `${origin}/#website-${locale}`;

export function websiteSchema(input: {
  origin: string;
  locale: "ua" | "en";
  path: string;
  name: string;
  description: string;
}): Schema {
  return {
    "@type": "WebSite",
    "@id": websiteId(input.origin, input.locale),
    name: input.name,
    description: input.description,
    url: absolute(input.origin, input.path),
    inLanguage: input.locale === "ua" ? "uk-UA" : "en-GB",
    publisher: { "@id": `${input.origin}/#organization` },
  };
}

// The published offer (§9.1) exempts food of proper quality from returns.
function returnPolicy(): Schema {
  return {
    "@type": "MerchantReturnPolicy",
    applicableCountry: "UA",
    returnPolicyCategory: "https://schema.org/MerchantReturnNotPermitted",
  };
}

export function productSchema(input: {
  origin: string;
  locale: "ua" | "en";
  product: Product;
  path: string;
  shippingServiceId?: string;
}): Schema {
  const { origin, product, shippingServiceId } = input;
  const url = absolute(origin, input.path);
  const description = product.seo?.description?.trim() || product.description;
  const species = product.latin?.trim();
  const characteristics = productCharacteristics(product, input.locale);
  if (species && !characteristics.some(({ value }) => value === species)) {
    characteristics.unshift({
      name: input.locale === "ua" ? "Вид" : "Species",
      value: species,
    });
  }
  const common = {
    brand: { "@type": "Brand", name: caviarBrand },
    category: "Food > Fish & Seafood > Caviar",
    description,
    ...(characteristics.length > 0 && {
      additionalProperty: characteristics.map((property) => ({
        "@type": "PropertyValue",
        ...property,
      })),
    }),
  };
  const variants = product.variants.map((variant) => {
    const listing = productVariantListing(
      origin,
      input.locale,
      product,
      variant,
    );
    return {
      "@type": "Product",
      "@id": `${listing.url}#product`,
      sku: variant.id,
      name: listing.name,
      description,
      url: listing.url,
      image: listing.image,
      size: listing.size,
      weight: {
        "@type": "QuantitativeValue",
        value: variant.weightGrams,
        unitCode: "GRM",
      },
      offers: {
        "@type": "Offer",
        url: listing.url,
        price: listing.price,
        priceCurrency: "UAH",
        availability: listing.inStock
          ? "https://schema.org/InStock"
          : "https://schema.org/OutOfStock",
        itemCondition: "https://schema.org/NewCondition",
        seller: { "@id": `${origin}/#organization` },
        ...(shippingServiceId && {
          shippingDetails: {
            "@type": "OfferShippingDetails",
            hasShippingService: { "@id": shippingServiceId },
          },
        }),
        hasMerchantReturnPolicy: returnPolicy(),
      },
    };
  });

  if (variants.length === 1) return { ...variants[0], ...common };

  return {
    "@type": "ProductGroup",
    "@id": `${url}#product-group`,
    ...common,
    name: product.name,
    url,
    productGroupID: product.id,
    variesBy: "https://schema.org/size",
    hasVariant: variants,
  };
}

export function faqSchema(
  pairs: readonly (readonly [string, string])[],
): Schema {
  return {
    "@type": "FAQPage",
    mainEntity: pairs.map(([question, answer]) => ({
      "@type": "Question",
      name: question,
      acceptedAnswer: { "@type": "Answer", text: answer },
    })),
  };
}

export function breadcrumbSchema(
  origin: string,
  trail: readonly { name: string; path: string }[],
): Schema {
  return {
    "@type": "BreadcrumbList",
    itemListElement: trail.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: absolute(origin, item.path),
    })),
  };
}

/**
 * Gift sets are requested through a manager rather than bought, so they carry no
 * `Offer`: declaring one would promise a checkout that does not exist.
 */
export function giftListSchema(input: {
  origin: string;
  path: string;
  name: string;
  gifts: readonly { path: string; name: string; image?: string }[];
}): Schema {
  return {
    "@type": "ItemList",
    name: input.name,
    url: absolute(input.origin, input.path),
    numberOfItems: input.gifts.length,
    // Listed, not sold: a manager assembles each set after a request, so there
    // is no price and no stock to offer. Calling them `Product` made Google
    // demand `offers` and mark all nine entries invalid — and it was right to,
    // because a product snippet promises something you can buy.
    itemListElement: input.gifts.map((gift, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: gift.name,
      url: absolute(input.origin, gift.path),
      ...(gift.image && { image: absolute(input.origin, gift.image) }),
    })),
  };
}

export function articleSchema(input: {
  origin: string;
  locale: "ua" | "en";
  path: string;
  headline: string;
  description: string;
  image?: string;
  published: string;
  modified: string;
}): Schema {
  const url = absolute(input.origin, input.path);
  return {
    "@type": "Article",
    "@id": `${url}#article`,
    headline: input.headline,
    description: input.description,
    url,
    inLanguage: input.locale === "ua" ? "uk-UA" : "en-GB",
    ...(input.image && { image: absolute(input.origin, input.image) }),
    datePublished: input.published,
    dateModified: input.modified,
    author: { "@id": `${input.origin}/#organization` },
    publisher: { "@id": `${input.origin}/#organization` },
    isPartOf: { "@id": websiteId(input.origin, input.locale) },
  };
}

/** One script per page: a single graph is cheaper to parse and easier to audit. */
export function schemaGraph(items: readonly Schema[]) {
  return JSON.stringify({
    "@context": "https://schema.org",
    "@graph": items,
  });
}
