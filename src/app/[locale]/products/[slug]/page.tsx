import { ui } from "@/components/ui/styles";
import { getTranslator } from "@/i18n";
import { isLocale } from "@/i18n/routing";
import { notFound } from "next/navigation";
import { StorefrontLink } from "@/components/store/storefront-link";
import { isTestProduct, requestedVariantId } from "@/domain/catalog";
import { storefrontCaviar } from "@/lib/server/catalog/storefront";
import { pageMetadata } from "@/lib/metadata";
import { productGraph } from "@/lib/seo-graph";
import { searchDescription } from "@/lib/product-listing";
import { JsonLd } from "@/components/seo/json-ld";
import { ProductDetails } from "@/components/store/product-details";
import { PageVisit } from "@/components/ui/page-visit";
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale, slug } = await params;
  if (!isLocale(locale)) notFound();
  const product = (await storefrontCaviar(locale)).find(
    (item) => item.slug === slug,
  );
  if (!product) return {};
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
export default async function ProductPage({
  params,
  searchParams,
}: PageProps<"/[locale]/products/[slug]">) {
  const { locale, slug } = await params;
  if (!isLocale(locale)) notFound();
  const product = (await storefrontCaviar(locale)).find(
    (item) => item.slug === slug,
  );
  if (!product) notFound();
  const initialVariantId = requestedVariantId(
    product,
    (await searchParams).variant,
  );
  const t = getTranslator(locale);
  return (
    <main id="main-content" className="product-page">
      <JsonLd items={productGraph(locale, product)} />
      <PageVisit />
      <StorefrontLink
        className={`b-link ${ui.bLink} product-back`}
        section="ikra"
      >
        {t("page.text3")}
      </StorefrontLink>
      <ProductDetails
        key={`${product.id}:${initialVariantId ?? ""}`}
        product={product}
        initialVariantId={initialVariantId}
      />
    </main>
  );
}
