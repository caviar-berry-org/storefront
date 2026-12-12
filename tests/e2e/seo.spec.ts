import { expect, test } from "@playwright/test";
import products from "../../src/content/products.json" with { type: "json" };
import { initialGifts } from "../../src/lib/catalog-fixtures";
import { getTranslator } from "../../src/i18n";

/**
 * Assistants were measured ignoring facts that live only in machine-readable
 * markup, so the facts a person could answer "where do I buy caviar in Ukraine"
 * with must exist in the server HTML. These assertions read the raw response,
 * exactly as a crawler does — no JavaScript runs.
 */
const homeTitles = {
  ua: "Осетрова ікра та ікра форелі",
  en: "Sturgeon caviar and trout roe",
} as const;

const facts = {
  ua: ["Нова пошта", "грн", "Україн", "ікр"],
  en: ["Nova Poshta", "Ukrain", "caviar"],
} as const;

for (const locale of ["ua", "en"] as const) {
  test(`published ${locale} gift sets have crawlable details and the inquiry opens`, async ({
    page,
    request,
  }) => {
    const sets = initialGifts();
    const tasting = sets.find(({ id }) => id === "tasting")!;
    const t = getTranslator(locale);
    const other = locale === "ua" ? "en" : "ua";
    await page.goto(`/${locale}#gifts`);
    for (const { id, data } of sets) {
      const path = `/${locale}/gifts/${id}`;
      await expect(page.locator(`#gifts a[href="${path}"]`)).toHaveCount(1);
      const result = await request.get(`${path}?utm_source=test`);
      expect(result.ok()).toBeTruthy();
      const html = await result.text();
      expect(html).toContain("ItemPage");
      expect(html).toContain("BreadcrumbList");
      expect(html).not.toContain('"@type":"Offer"');
      for (const item of data.items) expect(html).toContain(item[locale]);
    }
    expect(
      (await request.get(`/${locale}/gifts/unpublished-set`)).status(),
    ).toBe(404);
    await page.locator(`#gifts a[href="/${locale}/gifts/tasting"] img`).click();
    await expect(page).toHaveURL(new RegExp(`/${locale}/gifts/tasting$`));
    await expect(page.getByRole("heading", { level: 1 })).toContainText(
      locale === "ua" ? "Дегустація" : "Tasting",
    );
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      new RegExp(`/${locale}/gifts/tasting$`),
    );
    for (const [language, segment] of [
      ["uk", "ua"],
      ["en", "en"],
      ["x-default", "ua"],
    ]) {
      await expect(
        page.locator(`link[hreflang="${language}"]`),
      ).toHaveAttribute("href", new RegExp(`/${segment}/gifts/tasting$`));
    }
    const contents = page.locator("main article ul li");
    await expect(page.locator("#hdr")).toHaveClass(/\bis-compact\b/);
    const footer = page.locator("footer");
    await expect(footer.locator(".fb-bg img")).toHaveCount(1);
    await expect(footer.locator(".fb-emblem img")).toHaveCount(1);
    await expect(footer.locator(".fb-head h2")).toContainText(t("page.text1"));
    await expect(footer.locator("a[href^='mailto:']")).toHaveCount(1);
    await expect(contents).toHaveText(
      tasting.data.items.map((item) => item[locale]),
    );
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
      "content",
      /\/assets\/img\//,
    );
    await expect(page.locator('meta[property="og:image:alt"]')).toHaveAttribute(
      "content",
      tasting.data.alt[locale],
    );
    await page
      .getByRole("button", { name: t("gifts.text6"), exact: true })
      .click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();

    const openMenu = page.getByRole("button", { name: t("header.ariaLabel2") });
    if (await openMenu.isVisible()) await openMenu.click();
    await page
      .getByRole("link", { name: other.toUpperCase(), exact: true })
      .click();
    await expect(page).toHaveURL(new RegExp(`/${other}/gifts/tasting$`));
    const translation = getTranslator(other);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      translation("gifts.detailTitle", { name: tasting.data.name[other] }),
    );
    await page
      .getByRole("link", { name: translation("gifts.detailBack") })
      .click();
    await expect(page).toHaveURL(new RegExp(`/${other}#gifts$`));
  });

  test(`the ${locale} catalogue dialog uses the product page metadata`, async ({
    page,
  }) => {
    const path = `/${locale}/products/trout`;
    const metadata = () =>
      page.evaluate(() =>
        Array.from(
          document.querySelectorAll(
            'title, meta[name="description"], link[rel="canonical"], link[hreflang], meta[property^="og:"], meta[name^="twitter:"]',
          ),
          (element) => element.outerHTML,
        ).sort(),
      );

    await page.goto(path);
    const productMetadata = await metadata();
    await expect(page.locator(".pp-more h2 > button")).toHaveCount(4);
    const productName = (await page.locator("h1").textContent())!;
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      new RegExp(`${path}$`),
    );

    await page.goto(`/${locale}`);
    const heroHeading = page.getByRole("heading", { level: 1 });
    await expect(heroHeading).toContainText(
      locale === "ua" ? /ікра/i : /caviar/i,
    );
    const homeMetadata = await metadata();
    await page.locator(`#ikra .cc-foot a[href="${path}"]`).click();
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    const dialog = page.getByRole("dialog", { name: productName });
    await expect(dialog).toBeVisible();
    await expect.poll(metadata).toEqual(productMetadata);
    await expect(dialog.locator("h3 > button")).toHaveCount(4);
    await expect(
      dialog.getByRole("heading", { level: 2, name: productName }),
    ).toBeVisible();
    await expect(page.locator("h1")).toHaveCount(1);

    await page.goBack();
    await expect(dialog).toBeHidden();
    await expect.poll(metadata).toEqual(homeMetadata);
    await page.goForward();
    await expect(dialog).toBeVisible();
    await expect.poll(metadata).toEqual(productMetadata);

    await page.reload();
    await expect(dialog).toBeHidden();
    await expect(
      page.getByRole("heading", { level: 1, name: productName }),
    ).toBeVisible();
    await expect.poll(metadata).toEqual(productMetadata);
  });
}

for (const locale of ["ua", "en"] as const) {
  test(`the ${locale} species label reads exactly as it is stored`, async ({
    page,
  }) => {
    await page.goto(`/${locale}`);
    const slugs = await page
      .locator(`#ikra .cc-foot a[href^="/${locale}/products/"]`)
      .evaluateAll((links) =>
        links.map((link) => link.getAttribute("href")!.split("/").pop()!),
      );
    expect(slugs.length).toBeGreaterThan(0);
    for (const slug of slugs) {
      await page.goto(`/${locale}/products/${slug}`);
      const label = page.locator(".pp-latin").first();
      await expect(label).toHaveCSS("text-transform", "none");
      const graph = JSON.parse(
        await page
          .locator('script[type="application/ld+json"]')
          .first()
          .textContent()
          .then((text) => text!),
      ) as { "@graph": { additionalProperty?: { value: string }[] }[] };
      const stored = graph["@graph"].flatMap(
        (item) => item.additionalProperty ?? [],
      )[0]?.value;
      expect(stored, `no species in JSON-LD for ${slug}`).toBeTruthy();
      const shown = (await label.textContent())!.replace(/\*$/, "");
      expect(shown).toBe(stored);
    }
  });
}

for (const locale of ["ua", "en"] as const) {
  test(`the ${locale} home page states its commerce facts in server HTML`, async ({
    request,
  }) => {
    const response = await request.get(`/${locale}`);
    expect(response.status()).toBe(200);
    const html = await response.text();

    expect(html).toContain(
      `<title>${homeTitles[locale]} | Ukrainian Caviar Berry</title>`,
    );
    for (const fact of facts[locale]) expect(html).toContain(fact);
    // A price and a pack weight, not only a product name.
    expect(html).toMatch(/\d+\s*(г|g)\b/);
    // Contact details a person can act on.
    expect(html).toContain("sale@caviar.net.ua");
    // One schema.org graph that parses, with the page's own types.
    const graphs = [
      ...html.matchAll(
        /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g,
      ),
    ];
    expect(graphs).toHaveLength(1);
    const graph = JSON.parse(graphs[0]![1]!.replace(/\\u003c/g, "<")) as {
      "@graph": { "@type": string }[];
    };
    const types = graph["@graph"].map((item) => item["@type"]);
    expect(types).toContain("Organization");
    expect(types).toContain("WebSite");
    expect(types).toContain("FAQPage");
  });
}

test("each article is reachable by its own address and carries its full text", async ({
  request,
}) => {
  const home = await (await request.get("/ua")).text();
  // The card is a real link, not a button only JavaScript can open.
  const links = [...home.matchAll(/href="(\/ua\/journal\/[a-z-]+)"/g)].map(
    (match) => match[1]!,
  );
  expect(new Set(links).size).toBe(3);

  for (const path of new Set(links)) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    const html = await response.text();
    // Body copy, not just the headline that already existed on the card.
    const paragraphs = [...html.matchAll(/<p[^>]*>([^<]{120,})<\/p>/g)];
    expect(paragraphs.length, `${path} has no body copy`).toBeGreaterThan(0);
    const types = (
      JSON.parse(
        html
          .match(
            /<script type="application\/ld\+json">([\s\S]*?)<\/script>/,
          )![1]!
          .replace(/\\u003c/g, "<"),
      ) as { "@graph": { "@type": string }[] }
    )["@graph"].map((item) => item["@type"]);
    expect(types).toContain("Article");
    expect(types).toContain("BreadcrumbList");
  }
});

test("the sturgeon article has localized search metadata and crawlable product links", async ({
  request,
}) => {
  const localized = {
    ua: {
      species: "Руський осетер, бестер і стерлядь",
      title: "Види осетрових",
      seoTitle:
        "Осетер, бестер і стерлядь: чим відрізняються риби та їхня ікра",
      products: [
        "осетрова ікра Premium",
        "Ікра гібрида білуги",
        "Ікра стерляді",
      ],
    },
    en: {
      species: "Russian sturgeon, bester and sterlet",
      title: "Sturgeon species",
      seoTitle:
        "Russian sturgeon, bester and sterlet: fish and caviar compared",
      products: [
        "Premium sturgeon caviar",
        "Beluga Hybrid caviar",
        "Sterlet caviar",
      ],
    },
  };

  for (const [locale, { species, title, seoTitle, products }] of Object.entries(
    localized,
  )) {
    const response = await request.get(`/${locale}/journal/sturgeon-species`);
    expect(response.status()).toBe(200);
    const html = await response.text();
    expect(html).toContain(
      `<title>${seoTitle} | Ukrainian Caviar Berry</title>`,
    );
    const productLinks = [
      ...html.matchAll(
        /<a\b[^>]*href="\/(ua|en)\/products\/(premium|hybrid|sterlet)"[^>]*>([^<]+)<\/a>/g,
      ),
    ].map(([, language, slug, label]) => [language, slug, label]);
    expect(productLinks).toEqual(
      ["premium", "hybrid", "sterlet"].map((slug, i) => [
        locale,
        slug,
        products[i],
      ]),
    );
    const description = html.match(
      /<meta name="description" content="([^"]+)"/,
    )?.[1];
    expect(description).toContain(species);
    expect(description).toMatch(/\.$/);

    const json = html.match(
      /<script type="application\/ld\+json">([\s\S]*?)<\/script>/,
    )?.[1];
    expect(json).toBeTruthy();
    const graph = JSON.parse(json!)["@graph"];
    expect(graph).toContainEqual(
      expect.objectContaining({ "@type": "Article", description }),
    );
    expect(graph).toContainEqual(
      expect.objectContaining({
        "@type": "BreadcrumbList",
        itemListElement: [
          expect.objectContaining({
            position: 1,
            name: "Ukrainian Caviar Berry",
          }),
          expect.objectContaining({ position: 2, name: title }),
        ],
      }),
    );
  }
});

for (const locale of ["ua", "en"] as const) {
  test(`the ${locale} article reader closes when opening a linked product`, async ({
    page,
  }) => {
    await page.goto(`/${locale}`);
    await page
      .locator(`#blog a[href="/${locale}/journal/sturgeon-species"]`)
      .click();
    const reader = page.locator("#article");
    await expect(reader).toBeVisible();
    await expect(reader.locator(".rd-txt a")).toHaveCount(3);
    const link = reader.locator(`a[href="/${locale}/products/hybrid"]`);
    await link.focus();
    await link.press("Enter");
    await expect(page).toHaveURL(new RegExp(`/${locale}/products/hybrid$`));
    await expect(reader).toBeHidden();
    await expect(page.getByRole("dialog")).toBeVisible();
  });
}

test("a product page carries its offers and a canonical without query parameters", async ({
  request,
}) => {
  const home = await (await request.get("/ua")).text();
  const slug = home.match(/href="\/ua\/products\/([a-z0-9-]+)"/)?.[1];
  expect(slug, "no product link on the home page").toBeTruthy();
  const html = await (await request.get(`/ua/products/${slug}`)).text();

  const canonical = html.match(/rel="canonical" href="([^"]+)"/)?.[1] ?? "";
  expect(canonical).toContain(`/ua/products/${slug}`);
  expect(canonical).not.toContain("?");
  // HTML attributes are case-insensitive, and the dev server serialises hrefLang.
  expect(html).toMatch(/hreflang="x-default"/i);

  const graph = JSON.parse(
    html
      .match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)![1]!
      .replace(/\\u003c/g, "<"),
  ) as { "@graph": Record<string, unknown>[] };
  const product = graph["@graph"].find(
    (item) => item["@type"] === "ProductGroup",
  );
  expect(product).toBeTruthy();
  const breadcrumbs = graph["@graph"].find(
    (item) => item["@type"] === "BreadcrumbList",
  );
  expect(breadcrumbs?.itemListElement).toEqual([
    expect.objectContaining({ position: 1, name: "Ukrainian Caviar Berry" }),
    expect.objectContaining({ position: 2, name: expect.any(String) }),
  ]);
  const offers = JSON.stringify(product!.hasVariant);
  expect(offers).toContain("UAH");
  expect(offers).toMatch(/InStock|OutOfStock/);
  expect(offers).not.toContain("shippingRate");
});

for (const locale of ["ua", "en"] as const) {
  test(`every ${locale} pack link selects its own SKU before hydration`, async ({
    request,
  }) => {
    for (const product of products) {
      for (const variant of product.variants) {
        const path = `/${locale}/products/${product.slug}`;
        const response = await request.get(
          `${path}?variant=${variant.id}&utm_source=test`,
        );
        const html = await response.text();
        const checked = html.match(
          /<input[^>]*type="radio"[^>]*checked=""[^>]*>/g,
        );
        expect(response.status(), path).toBe(200);
        expect(checked, variant.id).toHaveLength(1);
        expect(checked![0]).toContain(`value="${variant.id}"`);
        expect(html).toMatch(new RegExp(`rel="canonical" href="[^"]+${path}"`));
        const json = html.match(
          /<script type="application\/ld\+json">([\s\S]*?)<\/script>/,
        )![1]!;
        const graph = JSON.parse(json)["@graph"] as Record<string, unknown>[];
        const service = graph.find((item) => item["@type"] === "Organization")
          ?.hasShippingService as Record<string, unknown>;
        const group = graph.find((item) => item["@type"] === "ProductGroup");
        expect(service).toEqual({
          "@type": "ShippingService",
          "@id": expect.stringMatching(new RegExp(`/${locale}#delivery$`)),
          name: expect.any(String),
          description: expect.stringMatching(/Нова пошта|Nova Poshta/),
          fulfillmentType: "https://schema.org/FulfillmentTypeDelivery",
          handlingTime: {
            "@type": "ServicePeriod",
            duration: {
              "@type": "QuantitativeValue",
              maxValue: 2,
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
        });
        expect(group?.hasVariant).toContainEqual(
          expect.objectContaining({
            sku: variant.id,
            image: expect.stringContaining(variant.image),
            offers: expect.objectContaining({
              url: expect.stringContaining(`${path}?variant=${variant.id}`),
              price: (variant.priceMinor / 100).toFixed(2),
              shippingDetails: {
                "@type": "OfferShippingDetails",
                hasShippingService: { "@id": service["@id"] },
              },
            }),
          }),
        );
      }
    }
  });
}

for (const locale of ["ua", "en"] as const) {
  test(`the ${locale} pages share one brand entity and clean breadcrumbs`, async ({
    request,
  }) => {
    const pages = [
      `/${locale}`,
      `/${locale}/products/sterlet`,
      `/${locale}/journal/sturgeon-species`,
    ];
    const seen: string[] = [];
    for (const path of pages) {
      const html = await (await request.get(path)).text();
      const scripts = html.match(
        /<script type="application\/ld\+json">[\s\S]*?<\/script>/g,
      )!;
      expect(scripts, `${path} must carry exactly one graph`).toHaveLength(1);
      const graph = JSON.parse(
        scripts[0]!
          .replace(/^<script type="application\/ld\+json">/, "")
          .replace(/<\/script>$/, "")
          .replace(/\\u003c/g, "<"),
      )["@graph"] as Record<string, string>[];

      const website = graph.find((item) => item["@type"] === "WebSite")!;
      seen.push(`${website["@id"]} ${website.url}`);
      const organization = graph.find(
        (item) => item["@type"] === "Organization",
      )!;
      expect(organization.logo).toMatch(/logo-mark\.png$/);
      expect(organization.address).toMatchObject({
        streetAddress: expect.any(String),
        addressLocality: expect.any(String),
        addressCountry: "UA",
      });

      const crumbs = graph.find((item) => item["@type"] === "BreadcrumbList");
      for (const crumb of (crumbs?.itemListElement ?? []) as unknown as {
        item: string;
      }[])
        expect(crumb.item, `${path} breadcrumb keeps a fragment`).not.toContain(
          "#",
        );
    }
    // One entity: the same @id must never carry two different urls.
    expect(new Set(seen).size).toBe(1);
  });
}

test("an article declares its dates, its author and its own preview", async ({
  request,
}) => {
  const response = await request.get("/ua/journal/sturgeon-species");
  const html = await response.text();
  const graph = JSON.parse(
    html
      .match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)![1]!
      .replace(/\\u003c/g, "<"),
  )["@graph"] as Record<string, string>[];
  const article = graph.find((item) => item["@type"] === "Article")!;
  expect(article.datePublished).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(article.dateModified).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(html).toContain('property="og:type" content="article"');
  expect(html).toContain(
    `property="article:published_time" content="${article.datePublished}"`,
  );
  expect(html).toContain(
    `property="article:modified_time" content="${article.dateModified}"`,
  );
  expect(article.author).toEqual(article.publisher);
  expect(article.image).toMatch(/journal-sturgeon-species\.jpg$/);
  const h1 = html
    .match(/<h1[^>]*>([\s\S]*?)<\/h1>/)![1]!
    .replace(/<[^>]+>/g, "");
  expect(article.headline).toBe(h1.trim());
  const image = new URL(
    "/assets/img/social/journal-sturgeon-species.jpg",
    response.url(),
  );
  expect(html).toContain(`property="og:image" content="${image.href}"`);
});

type ProductNode = {
  "@type": string;
  offers?: { price: string; availability: string };
  hasVariant?: ProductNode[];
};

for (const locale of ["ua", "en"] as const) {
  test(`the ${locale} snippet quotes the lowest price a visitor can actually buy`, async ({
    page,
    request,
  }) => {
    await page.goto(`/${locale}`);
    const slugs = await page
      .locator(`#ikra .cc-foot a[href^="/${locale}/products/"]`)
      .evaluateAll((links) =>
        links.map((link) => link.getAttribute("href")!.split("/").pop()!),
      );
    expect(slugs.length).toBeGreaterThan(0);
    for (const slug of slugs) {
      const html = await (
        await request.get(`/${locale}/products/${slug}`)
      ).text();
      const description = html.match(
        /<meta name="description" content="([^"]+)"/,
      )![1]!;
      expect(description.length).toBeLessThanOrEqual(160);

      const graph = JSON.parse(
        html
          .match(
            /<script type="application\/ld\+json">([\s\S]*?)<\/script>/,
          )![1]!
          .replace(/\\u003c/g, "<"),
      )["@graph"] as ProductNode[];
      const item = graph.find((node) =>
        ["ProductGroup", "Product"].includes(node["@type"]),
      )!;
      const sellable = (item.hasVariant ?? [item])
        .map((variant) => variant.offers!)
        .filter((offer) => offer.availability.includes("InStock"))
        .map((offer) => Number(offer.price));

      const quoted = /([\d\s\u00a0,]*\d)\s*\u00a0?(грн|UAH)/.exec(description);
      if (!sellable.length) {
        expect(quoted, `${slug} promises a price with nothing in stock`).toBe(
          null,
        );
        continue;
      }
      expect(quoted, `${slug} quotes no price`).not.toBe(null);
      expect(Number(quoted![1]!.replace(/[\s\u00a0,]/g, ""))).toBe(
        Math.min(...sellable),
      );
    }
  });
}

test("a preview deployment publishes no map, feed, llms.txt or indexing", async ({
  request,
}) => {
  const robots = await (await request.get("/robots.txt")).text();
  expect(robots).toContain("Disallow: /");
  expect(robots).not.toContain("Sitemap:");
  const sitemap = await request.get("/sitemap.xml");
  expect(await sitemap.text()).not.toContain("<loc>");
  expect((await request.get("/llms.txt")).status()).toBe(404);
  const feed = await request.get("/feeds/google-merchant-ua.xml");
  expect(feed.status()).toBe(404);
  expect(feed.headers()["x-robots-tag"]).toContain("noindex");
});
