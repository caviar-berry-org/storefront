import type { MetadataRoute } from "next";
import { isTestProduct } from "@/domain/catalog";
import { journal } from "@/content/journal";
import { localizedPath, locales } from "@/i18n/routing";
import { site } from "@/lib/metadata";
import { storefrontCaviar } from "@/lib/server/catalog/storefront";

type Entry = {
  path: string;
  changeFrequency: MetadataRoute.Sitemap[number]["changeFrequency"];
  priority: number;
  images?: string[];
  lastModified?: string;
};

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (!site.production) return [];
  const products = (await storefrontCaviar("ua")).filter(
    (product) => !isTestProduct(product),
  );
  const entries: Entry[] = [
    { path: "", changeFrequency: "weekly", priority: 1 },
    ...products.map((product) => ({
      path: `/products/${product.slug}`,
      changeFrequency: "weekly" as const,
      priority: 0.9,
      images: [product.seo?.image, product.servingImage].filter(
        (image): image is string => Boolean(image),
      ),
    })),
    ...journal.map((article) => ({
      path: `/journal/${article.slug}`,
      changeFrequency: "yearly" as const,
      priority: 0.5,
      images: [article.image],
      lastModified: article.updated,
    })),
  ];
  return entries.flatMap((entry) => {
    const uk = new URL(localizedPath("ua", entry.path), site.url).href;
    const en = new URL(localizedPath("en", entry.path), site.url).href;
    return locales.map((locale) => ({
      url: locale === "ua" ? uk : en,
      changeFrequency: entry.changeFrequency,
      priority: entry.priority,
      lastModified: entry.lastModified,
      alternates: { languages: { uk, en, "x-default": uk } },
      ...(entry.images?.length && {
        images: entry.images.map((image) => new URL(image, site.url).href),
      }),
    }));
  });
}
