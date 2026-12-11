import { ui } from "@/components/ui/styles";
import { getTranslator } from "@/i18n";
import { StorefrontLink } from "@/components/store/storefront-link";
import { requestedVariantId } from "@/domain/catalog";
import {
  generateProductMetadata,
  storefrontProduct,
} from "@/lib/server/catalog/product-page";
import { productGraph } from "@/lib/seo-graph";
import { JsonLd } from "@/components/seo/json-ld";
import { ProductDetails } from "@/components/store/product-details";
import { PageVisit } from "@/components/ui/page-visit";

export const generateMetadata = generateProductMetadata;

export default async function ProductPage({
  params,
  searchParams,
}: PageProps<"/[locale]/products/[slug]">) {
  const { locale, product } = await storefrontProduct(params);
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
