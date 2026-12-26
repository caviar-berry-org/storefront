import { isTestProduct, type Product } from "../domain/catalog.ts";
import { productCharacteristics } from "../domain/product-characteristics.ts";
import { getTranslator } from "../i18n/index.ts";
import { caviarBrand, productVariantListing } from "./product-listing.ts";
import { bundledCatalogSource } from "./bundled-catalog-source.ts";
import {
  matchesProfile,
  reviewedProfile,
  promoServingPhotos,
} from "../content/promo-profiles.ts";
import type { PromoCampaign } from "../domain/promo-campaign.ts";
import { campaignDeadline, type PromoSetView } from "../domain/promo-sets.ts";

const t = getTranslator("ua");

const merchantNames = new Map([
  ["Осетрова ікра Premium", "Чорна осетрова ікра Premium"],
  ["Ікра стерляді", "Чорна ікра стерляді"],
  ["Ікра гібрида білуги", "Чорна ікра гібрида білуги"],
  ["Ікра форелі", "Червона ікра форелі"],
]);

function merchantTitle(name: string, size: string) {
  const title = merchantNames.get(name);
  return title ? `${title}, ${size} — ${caviarBrand}` : `${name}, ${size}`;
}

function xml(value: string) {
  return value
    .replace(
      /[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu,
      "",
    )
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function detailsXml(
  fields: { name: string; value: string }[],
  description: string,
) {
  return fields
    .filter(
      ({ name, value }) =>
        value?.trim() &&
        name.length <= 140 &&
        name.length + value.length <= 150 &&
        !description.includes(value),
    )
    .map(
      ({ name, value }) => `
      <g:product_detail>
        <g:attribute_name>${xml(name)}</g:attribute_name>
        <g:attribute_value>${xml(value)}</g:attribute_value>
      </g:product_detail>`,
    )
    .join("");
}

function extraImages(origin: string, primary: string, paths: string[]) {
  const urls = new Set(paths.map((path) => new URL(path, origin).href));
  urls.delete(primary);
  return [...urls]
    .slice(0, 10)
    .map(
      (url) => `
      <g:additional_image_link>${xml(url)}</g:additional_image_link>`,
    )
    .join("");
}

function servingViews(product: Product) {
  const card = bundledCatalogSource(product.servingImage);
  const detail =
    product.detailServingImage &&
    bundledCatalogSource(product.detailServingImage);
  const photos: string[] = [];
  if (card === `/assets/img/catalog/${product.id}-card.webp`) photos.push(card);
  if (
    (product.id === "sterlet" || product.id === "premium") &&
    detail === `/assets/img/prod/${product.id}/detail-extra-1.webp`
  )
    photos.push(detail);
  return photos;
}

function firstSentence(value: string) {
  return value.trim().split(/(?<=\.)\s+/u, 1)[0] ?? "";
}

export function googleMerchantFeed(
  origin: string,
  products: readonly Product[],
) {
  const items = products
    .filter((product) => !isTestProduct(product))
    .flatMap((product) => {
      const details = detailsXml(
        [
          ...productCharacteristics(product, "ua"),
          { name: t("merchant.taste"), value: firstSentence(product.taste) },
          { name: t("productDetails.title2"), value: product.nutrition },
        ],
        product.description,
      );
      const photos = servingViews(product);
      const pairing = firstSentence(product.pairing);
      const copy = [product.description.trim()];
      if (
        /^(з |із |окремо, )/u.test(pairing) &&
        !product.description.includes(pairing)
      )
        copy.push(t("merchant.serve", { pairing }));
      return product.variants.map((variant) => {
        const listing = productVariantListing(origin, "ua", product, variant);
        const name = merchantNames.get(product.name);
        const description = name
          ? t("merchant.pack", {
              name,
              weight: listing.size,
              description: copy.join(" "),
            })
          : product.description;
        if (!listing.image.startsWith("https://")) {
          throw new Error(
            `Merchant image requires HTTPS for SKU ${variant.id}`,
          );
        }
        return `    <item>
      <g:id>${xml(variant.id)}</g:id>
      <title>${xml(merchantTitle(product.name, listing.size))}</title>
      <description>${xml(description)}</description>
      <link>${xml(listing.url)}</link>
      <g:image_link>${xml(listing.image)}</g:image_link>${extraImages(origin, listing.image, photos)}
      <g:unit_pricing_measure>${variant.weightGrams} g</g:unit_pricing_measure>
      <g:unit_pricing_base_measure>100 g</g:unit_pricing_base_measure>
      <g:price>${listing.price} UAH</g:price>
      <g:availability>${listing.inStock ? "in_stock" : "out_of_stock"}</g:availability>
      <g:condition>new</g:condition>
      <g:brand>${xml(caviarBrand)}</g:brand>
      <g:product_type>${xml(`Ікра > ${product.name}`)}</g:product_type>${details}${
        product.variants.length > 1
          ? `
      <g:item_group_id>${xml(product.id)}</g:item_group_id>
      <g:item_group_title>${xml(product.name)}</g:item_group_title>
      <g:size>${xml(listing.size)}</g:size>
      <g:variant_option>
        <g:name>${xml(t("product.packSize"))}</g:name>
        <g:value>${xml(listing.size)}</g:value>
      </g:variant_option>`
          : ""
      }
    </item>`;
      });
    });

  return channel(origin, items);
}

function channel(origin: string, items: string[]) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
  <channel>
    <title>${xml(caviarBrand)}</title>
    <link>${xml(new URL("/ua", origin).href)}</link>
    <description>${xml(t("layout.description1"))}</description>
${items.join("\n")}
  </channel>
</rss>
`;
}

function setItem(origin: string, set: PromoSetView, campaign: PromoCampaign) {
  const profile = reviewedProfile(set);
  if (!profile || !matchesProfile(set)) return [];
  const base = "/assets/img/merchant-sets/" + profile;
  const image = new URL(base + "-profile.webp", origin).href;
  const photos = set.gallery.flatMap(({ key, src }) => {
    if (src) return [];
    if (key === "top") return [base + "-top.webp"];
    return promoServingPhotos.some((photo) => photo === key)
      ? ["/assets/img/promo-sets/" + key + "-1450.webp"]
      : [];
  });
  const kg = set.weightGrams >= 1000;
  const weight = new Intl.NumberFormat("uk", {
    style: "unit",
    unit: kg ? "kilogram" : "gram",
  }).format(kg ? set.weightGrams / 1000 : set.weightGrams);
  const plural = new Intl.PluralRules("uk").select(set.jars);
  const jars =
    set.jars +
    " " +
    t(
      plural === "one"
        ? "promoSet.jar"
        : plural === "few"
          ? "promoSet.few"
          : "promoSet.many",
    );
  const title = t("merchant.setTitle", {
    name: set.name,
    weight: t("promoSet.weight", { weight }),
    jars,
  });
  const contents = new Map<string, string[]>();
  for (const item of set.items) {
    const size = item.weightGrams + t("catalog.text5");
    const name = merchantNames.get(item.name) ?? item.name;
    const packs = contents.get(name) ?? [];
    packs.push(item.quantity > 1 ? item.quantity + " × " + size : size);
    contents.set(name, packs);
  }
  const description = [
    ...Array.from(contents, ([name, packs]) => name + " — " + packs.join(", ")),
    ...set.extras,
    set.hasPackaging ? undefined : campaign.ready.ua,
  ]
    .filter((text): text is string => Boolean(text?.trim()))
    .map((text) => text.trim().replace(/([^.!?])$/, "$1."))
    .join(" ");
  const details = detailsXml(
    [
      { name: t("merchant.net"), value: weight },
      { name: t("merchant.jars"), value: String(set.jars) },
    ],
    "",
  );
  const expiry =
    new Date(campaignDeadline(campaign.endsOn)).toISOString().slice(0, 16) +
    "Z";
  return [
    `    <item>
      <g:id>${xml(set.variantId)}</g:id>
      <title>${xml(title)}</title>
      <description>${xml(description)}</description>
      <link>${xml(new URL("/ua/promo-sets/" + set.id, origin).href)}</link>
      <g:image_link>${xml(image)}</g:image_link>${extraImages(origin, image, photos)}
      <g:price>${(set.priceMinor / 100).toFixed(2)} UAH</g:price>
      <g:availability>${set.stockQuantity > 0 ? "in_stock" : "out_of_stock"}</g:availability>
      <g:expiration_date>${expiry}</g:expiration_date>
      <g:condition>new</g:condition>
      <g:brand>${xml(caviarBrand)}</g:brand>
      <g:product_type>${xml("Ікра > " + t("promoSet.kind"))}</g:product_type>${details}
    </item>`,
  ];
}

export function googleMerchantSets(
  origin: string,
  offer: { campaign: PromoCampaign; sets: PromoSetView[] } | null,
) {
  return channel(
    origin,
    offer
      ? offer.sets.flatMap((set) => setItem(origin, set, offer.campaign))
      : [],
  );
}
