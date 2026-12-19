import { isTestProduct, type Product } from "../domain/catalog.ts";
import { productCharacteristics } from "../domain/product-characteristics.ts";
import { getTranslator } from "../i18n/index.ts";
import { caviarBrand, productVariantListing } from "./product-listing.ts";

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

export function googleMerchantFeed(
  origin: string,
  products: readonly Product[],
) {
  const t = getTranslator("ua");
  const items = products
    .filter((product) => !isTestProduct(product))
    .flatMap((product) => {
      const details = productCharacteristics(product, "ua")
        .filter(
          ({ name, value }) =>
            name.length <= 140 &&
            name.length + value.length <= 150 &&
            !product.description.includes(value),
        )
        .map(
          ({ name, value }) => `
      <g:product_detail>
        <g:attribute_name>${xml(name)}</g:attribute_name>
        <g:attribute_value>${xml(value)}</g:attribute_value>
      </g:product_detail>`,
        )
        .join("");
      return product.variants.map((variant) => {
        const listing = productVariantListing(origin, "ua", product, variant);
        if (!listing.image.startsWith("https://")) {
          throw new Error(
            `Merchant image requires HTTPS for SKU ${variant.id}`,
          );
        }
        return `    <item>
      <g:id>${xml(variant.id)}</g:id>
      <title>${xml(merchantTitle(product.name, listing.size))}</title>
      <description>${xml(product.description)}</description>
      <link>${xml(listing.url)}</link>
      <g:image_link>${xml(listing.image)}</g:image_link>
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
