import "server-only";

import { notFound } from "next/navigation";
import { isTestProduct } from "@/domain/catalog";
import { isLocale } from "@/i18n/routing";
import { pageMetadata } from "@/lib/metadata";
import { searchDescription } from "@/lib/product-listing";
import { storefrontCaviar } from "./storefront";

type ProductPageParams = Promise<{ locale: string; slug: string }>;

export async function storefrontProduct(params: ProductPageParams) {
  const { locale, slug } = await params;
  if (!isLocale(locale)) notFound();
  const product = (await storefrontCaviar(locale)).find(
    (item) => item.slug === slug,
  );
  if (!product) notFound();
  return { locale, product };
}

export async function generateProductMetadata({
  params,
}: {
  params: ProductPageParams;
}) {
  const { locale, product } = await storefrontProduct(params);
  const metadata = pageMetadata(
    locale,
    product.seo?.title?.trim() || product.name,
    searchDescription(product, locale),
    `/products/${product.slug}`,
    product.seo?.image || product.variants[0]?.image,
  );
  return isTestProduct(product)
    ? { ...metadata, robots: { index: false, follow: false } }
    : metadata;
}
