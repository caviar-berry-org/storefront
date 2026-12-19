import assert from "node:assert/strict";
import test from "node:test";
import {
  articleSchema,
  breadcrumbSchema,
  faqSchema,
  giftListSchema,
  productSchema,
  schemaGraph,
} from "../../src/domain/structured-data.ts";
import { requestedVariantId, type Product } from "../../src/domain/catalog.ts";
import { googleMerchantFeed } from "../../src/lib/google-merchant-feed.ts";
import { searchDescription } from "../../src/lib/product-listing.ts";
import { initialCaviar } from "../../src/lib/catalog-fixtures.ts";
import { productView } from "../../src/domain/managed-catalog.ts";

const origin = "https://caviar.net.ua";

const product = {
  id: "sterlet",
  slug: "sterlet",
  name: "Ікра стерляді",
  description: "Ніжна ікра стерляді",
  latin: "Acipenser ruthenus",
  servingImage: "/assets/img/serve-premium.jpg",
  lidImage: "/assets/img/prod/lid.webp",
  roeImage: "/assets/img/prod/roe.webp",
  roeTile: 1,
  servingAlt: "",
  gallery: [],
  season: null,
  intro: null,
  taste: "",
  fish: null,
  grain: "",
  ingredients: "",
  storage: "",
  nutrition: "",
  allergen: "",
  pairing: "",
  plate: "",
  englishName: "Sterlet caviar",
  variants: [
    {
      id: "sterlet-50",
      weightGrams: 50,
      priceMinor: 150000,
      available: true,
      stockQuantity: 4,
      image: "/assets/img/prod/50.webp",
      imageIsRepresentative: false,
    },
    {
      id: "sterlet-100",
      weightGrams: 100,
      priceMinor: 280050,
      available: true,
      stockQuantity: 0,
      image: "/assets/img/prod/100.webp",
      imageIsRepresentative: false,
    },
  ],
} as unknown as Product;

test("every pack is a Product with a direct link and an exact Offer", () => {
  const shippingServiceId = `${origin}/ua#delivery`;
  const schema = productSchema({
    origin,
    locale: "ua",
    product,
    path: "/ua/products/sterlet",
    shippingServiceId,
  });
  assert.equal(schema["@type"], "ProductGroup");
  assert.equal(schema.productGroupID, "sterlet");
  assert.equal(schema.variesBy, "https://schema.org/size");
  assert.equal(schema.url, `${origin}/ua/products/sterlet`);
  assert.deepEqual(
    schema.hasVariant,
    product.variants.map((variant, index) => {
      const url = `${origin}/ua/products/sterlet?variant=${variant.id}`;
      const size = `${variant.weightGrams} г`;
      return {
        "@type": "Product",
        "@id": `${url}#product`,
        sku: variant.id,
        name: `${product.name}, ${size}`,
        description: product.description,
        url,
        image: `${origin}${variant.image}`,
        size,
        weight: {
          "@type": "QuantitativeValue",
          value: variant.weightGrams,
          unitCode: "GRM",
        },
        offers: {
          "@type": "Offer",
          url,
          price: index === 0 ? "1500.00" : "2800.50",
          priceCurrency: "UAH",
          availability:
            index === 0
              ? "https://schema.org/InStock"
              : "https://schema.org/OutOfStock",
          itemCondition: "https://schema.org/NewCondition",
          seller: { "@id": `${origin}/#organization` },
          shippingDetails: {
            "@type": "OfferShippingDetails",
            hasShippingService: { "@id": shippingServiceId },
          },
          hasMerchantReturnPolicy: {
            "@type": "MerchantReturnPolicy",
            applicableCountry: "UA",
            returnPolicyCategory:
              "https://schema.org/MerchantReturnNotPermitted",
          },
        },
      };
    }),
  );
});

test("a single pack stays a plain Product", () => {
  const schema = productSchema({
    origin,
    locale: "en",
    product: { ...product, variants: [product.variants[0]!] },
    path: "/en/products/sterlet",
  });
  assert.equal(schema["@type"], "Product");
  assert.equal(schema.sku, "sterlet-50");
  assert.equal(schema.size, "50 g");
  assert.equal(schema.url, `${origin}/en/products/sterlet?variant=sterlet-50`);
  assert.equal((schema.offers as Record<string, unknown>).price, "1500.00");
});

test("the species reaches JSON-LD exactly as staff entered it", () => {
  const latin = "A. BAERII / A. GUELDENSTAEDTII / HUSO HUSO \u00d7 A. RUTHENUS";
  for (const locale of ["ua", "en"] as const) {
    const schema = productSchema({
      origin,
      locale,
      product: { ...product, latin: `  ${latin}  ` },
      path: `/${locale}/products/sterlet`,
    });
    const species = (
      schema.additionalProperty as { name: string; value: string }[]
    )[0]!;
    assert.equal(species.name, locale === "ua" ? "Вид" : "Species");
    assert.equal(species.value, latin);
  }
});

test("confirmed catalogue characteristics reach structured data and the XML feed", () => {
  const withDetails = {
    ...product,
    fish: "Стерлядь",
    grain: "1,5–2 мм",
    ingredients: "Ікра стерляді та сіль",
    allergen: "Риба & рибні продукти",
    storage: " ",
    description: "Ікра стерляді, зерно 1,5–2 мм.",
  };
  const schema = productSchema({
    origin,
    locale: "ua",
    product: withDetails,
    path: "/ua/products/sterlet",
  });
  assert.deepEqual(
    (schema.additionalProperty as { value: string }[]).map(
      ({ value }) => value,
    ),
    [
      product.latin,
      withDetails.fish,
      withDetails.grain,
      withDetails.ingredients,
      withDetails.allergen,
    ],
  );
  const feed = googleMerchantFeed(origin, [withDetails]);
  assert.match(
    feed,
    /<g:product_type>Ікра &gt; Ікра стерляді<\/g:product_type>/,
  );
  assert.match(
    feed,
    /<g:attribute_value>Риба &amp; рибні продукти<\/g:attribute_value>/,
  );
  assert.doesNotMatch(feed, /<g:attribute_value>1,5–2 мм<\/g:attribute_value>/);
  assert.doesNotMatch(feed, /<g:attribute_name>Зберігання<\/g:attribute_name>/);
});

test("only a single SKU belonging to the product overrides the default", () => {
  assert.equal(requestedVariantId(product, "sterlet-100"), "sterlet-100");
  for (const invalid of [
    undefined,
    "",
    "missing",
    "trout-100",
    ["sterlet-50", "sterlet-100"],
  ]) {
    assert.equal(requestedVariantId(product, invalid), undefined);
  }
});

test("Merchant expands all eleven pack titles without renaming catalogue products", () => {
  const products = initialCaviar().map(({ data }) =>
    productView(data, "ua", "2026-12-19"),
  );
  const xml = googleMerchantFeed(origin, products);
  const names: Record<string, string> = {
    premium: "Чорна осетрова ікра Premium",
    sterlet: "Чорна ікра стерляді",
    hybrid: "Чорна ікра гібрида білуги",
    trout: "Червона ікра форелі",
  };
  assert.equal(xml.match(/<item>/g)?.length, 11);
  for (const item of products) {
    for (const pack of item.variants) {
      const title = `${names[item.id]}, ${pack.weightGrams} г — Ukrainian Caviar Berry`;
      assert.ok(
        xml.includes(`<g:id>${pack.id}</g:id>\n      <title>${title}</title>`),
        title,
      );
    }
  }
  assert.equal(
    products.find((item) => item.id === "trout")?.name,
    "Ікра форелі",
  );
});

test("the Merchant feed escapes XML and retains unavailable published packs", () => {
  const xml = googleMerchantFeed(origin, [
    {
      ...product,
      name: "Ікра & <назва>",
      description: 'Опис "товару" \u0000',
      variants: [
        { ...product.variants[0]!, id: "a&b", image: "/photo.webp?x=1&y=2" },
        product.variants[1]!,
      ],
    },
    { ...product, id: "checkout-test" },
  ]);
  assert.equal(xml.match(/<item>/g)?.length, 2);
  assert.match(xml, /<g:id>a&amp;b<\/g:id>/);
  assert.match(xml, /<title>Ікра &amp; &lt;назва&gt;, 50 г<\/title>/);
  assert.match(xml, /<description>Опис &quot;товару&quot; <\/description>/);
  assert.ok(!xml.includes("\u0000"));
  assert.ok(
    xml.includes(`<link>${origin}/ua/products/sterlet?variant=a%26b</link>`),
  );
  assert.ok(
    xml.includes(
      `<g:image_link>${origin}/photo.webp?x=1&amp;y=2</g:image_link>`,
    ),
  );
  assert.equal(
    xml.match(/<g:item_group_id>sterlet<\/g:item_group_id>/g)?.length,
    2,
  );
  assert.match(xml, /<g:size>100 г<\/g:size>/);
  assert.match(
    xml,
    /<g:variant_option>\s*<g:name>Фасування<\/g:name>\s*<g:value>100 г<\/g:value>/,
  );
  assert.match(
    xml,
    /<g:price>2800.50 UAH<\/g:price>\s*<g:availability>out_of_stock<\/g:availability>/,
  );
  assert.ok(!xml.includes("checkout-test"));
  assert.doesNotMatch(xml, /<g:(?:gtin|mpn|shipping)>/);
});

test("questions, crumbs and gifts describe only what the page really offers", () => {
  const faq = faqSchema([
    ["Яку ікру обрати?", "Для знайомства радимо стерлядь."],
  ]);
  assert.equal(faq["@type"], "FAQPage");
  const questions = faq.mainEntity as Record<string, unknown>[];
  assert.equal(questions[0]!.name, "Яку ікру обрати?");
  assert.equal(
    (questions[0]!.acceptedAnswer as Record<string, unknown>).text,
    "Для знайомства радимо стерлядь.",
  );

  const crumbs = breadcrumbSchema(origin, [
    { name: "Ukrainian Caviar Berry", path: "/ua" },
    { name: "Ікра", path: "/ua#ikra" },
    { name: "Ікра стерляді", path: "/ua/products/sterlet" },
  ]).itemListElement as Record<string, unknown>[];
  assert.deepEqual(
    crumbs.map((item) => item.position),
    [1, 2, 3],
  );
  assert.equal(crumbs[2]!.item, `${origin}/ua/products/sterlet`);

  // Gift sets create a manager request, not a purchase: no price, no offer.
  const gifts = giftListSchema({
    origin,
    path: "/ua#gifts",
    name: "Подарунки",
    gifts: [
      {
        path: "/ua/gifts/tasting",
        name: "Дегустаційний набір",
        image: "/a.webp",
      },
    ],
  });
  assert.equal(gifts.numberOfItems, 1);
  const serialized = JSON.stringify(gifts);
  assert.ok(!serialized.includes("Offer"));
  assert.ok(!serialized.includes("price"));
  // Nor a Product: Google requires an offer on every one, and rightly so —
  // these are assembled on request, so there is nothing to put a price on.
  assert.ok(!serialized.includes("Product"), serialized);
  const first = (gifts.itemListElement as Record<string, unknown>[])[0]!;
  assert.equal(first.name, "Дегустаційний набір");
  assert.equal(first.url, `${origin}/ua/gifts/tasting`);
});

test("an article states when it was published, when it changed and who wrote it", () => {
  const schema = articleSchema({
    origin,
    locale: "ua",
    path: "/ua/journal/sturgeon-species",
    headline: "Види осетрових",
    description: "Осетер, бестер і стерлядь.",
    image: "/assets/img/social/journal-sturgeon-species.jpg",
    published: "2026-11-15",
    modified: "2026-11-29",
  });
  assert.equal(schema["@type"], "Article");
  assert.equal(schema.headline, "Види осетрових");
  assert.equal(schema.datePublished, "2026-11-15");
  assert.equal(schema.dateModified, "2026-11-29");
  assert.deepEqual(schema.author, { "@id": `${origin}/#organization` });
  assert.deepEqual(schema.publisher, { "@id": `${origin}/#organization` });
  assert.equal(
    schema.image,
    `${origin}/assets/img/social/journal-sturgeon-species.jpg`,
  );
});

test("the snippet carries the lowest sellable price, and never promises one it has not", () => {
  const sellable = { ...product };
  assert.equal(
    searchDescription(sellable, "ua"),
    "Ніжна ікра стерляді Ціна від 1\u00a0500\u00a0грн за 50 г. Доставка по Україні.",
  );
  assert.equal(
    searchDescription(sellable, "en"),
    "Ніжна ікра стерляді From 1,500\u00a0UAH for 50 g. Delivery across Ukraine.",
  );

  // The cheapest pack wins, whatever order the catalogue lists them in.
  const reordered = {
    ...product,
    variants: [...product.variants].reverse(),
  };
  assert.equal(
    searchDescription(reordered, "ua"),
    searchDescription(sellable, "ua"),
  );

  // Nothing to sell: no price, and no promise of availability.
  const soldOut = {
    ...product,
    variants: product.variants.map((variant) => ({
      ...variant,
      available: false,
      stockQuantity: 0,
    })),
  };
  assert.equal(searchDescription(soldOut, "ua"), product.description);

  // An admin description is published exactly as written, without a tail.
  const manual = {
    ...product,
    seo: { description: "  Ручний опис із адмінки.  " },
  } as Product;
  assert.equal(searchDescription(manual, "ua"), "Ручний опис із адмінки.");
});

test("every catalogue snippet stays inside what search engines show", () => {
  const products = initialCaviar().flatMap(({ data }) =>
    (["ua", "en"] as const).map((locale) => ({
      locale,
      product: productView(data, locale, "2026-12-10"),
    })),
  );
  assert.ok(products.length >= 8);
  for (const { locale, product: item } of products) {
    const snippet = searchDescription(item, locale);
    assert.ok(
      snippet.length <= 160,
      `${item.slug} (${locale}) is ${snippet.length} characters: ${snippet}`,
    );
    assert.ok(
      snippet.length >= 120,
      `${item.slug} (${locale}) is only ${snippet.length}`,
    );
    assert.match(
      snippet,
      locale === "ua" ? /Доставка по Україні\.$/ : /Delivery across Ukraine\.$/,
    );
  }
});

test("a catalogue description cannot close the script tag it travels in", () => {
  const hostile = {
    ...product,
    description: '</script><img src=x onerror="alert(1)">',
  } as unknown as Product;
  const body = schemaGraph([
    productSchema({
      origin,
      locale: "ua",
      product: hostile,
      path: "/ua/products/sterlet",
    }),
  ]).replace(/</g, "\\u003c");
  assert.ok(!body.includes("</script"));
  assert.ok(!body.includes("<img"));
  // Still valid JSON once the escape is undone, which is how a parser reads it.
  const parsed = JSON.parse(body.replace(/\\u003c/g, "<")) as {
    "@graph": Record<string, unknown>[];
  };
  assert.equal(
    parsed["@graph"][0]!.description,
    '</script><img src=x onerror="alert(1)">',
  );
});
