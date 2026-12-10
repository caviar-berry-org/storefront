import { expect, test } from "@playwright/test";
import products from "../../src/content/products.json" with { type: "json" };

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

test("the sturgeon article has a complete localized summary and journal breadcrumb", async ({
  request,
}) => {
  const localized = {
    ua: {
      species: "Руський осетер, бестер і стерлядь",
      journal: "Історія смаку",
    },
    en: {
      species: "Russian sturgeon, bester and sterlet",
      journal: "Stories of taste",
    },
  };

  for (const [locale, { species, journal }] of Object.entries(localized)) {
    const response = await request.get(`/${locale}/journal/sturgeon-species`);
    expect(response.status()).toBe(200);
    const html = await response.text();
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
        itemListElement: expect.arrayContaining([
          expect.objectContaining({ position: 2, name: journal }),
        ]),
      }),
    );
  }
});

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
  expect(breadcrumbs?.itemListElement).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ position: 2, name: "Ікра" }),
    ]),
  );
  const offers = JSON.stringify(product!.hasVariant);
  expect(offers).toContain("UAH");
  expect(offers).toMatch(/InStock|OutOfStock/);
  // Never a shipping rate we do not charge.
  expect(offers).not.toContain("shippingDetails");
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
        const group = JSON.parse(json)["@graph"].find(
          (item: { "@type": string }) => item["@type"] === "ProductGroup",
        );
        expect(group.hasVariant).toContainEqual(
          expect.objectContaining({
            sku: variant.id,
            image: expect.stringContaining(variant.image),
            offers: expect.objectContaining({
              url: expect.stringContaining(`${path}?variant=${variant.id}`),
              price: (variant.priceMinor / 100).toFixed(2),
            }),
          }),
        );
      }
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
