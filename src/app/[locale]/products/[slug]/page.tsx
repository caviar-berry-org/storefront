import { getTranslator } from "@/i18n";
import { StorefrontBackLink } from "@/components/store/storefront-back-link";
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
      <div className="product-back">
        <StorefrontBackLink section="ikra">
          {t("page.text3")}
        </StorefrontBackLink>
      </div>
      <ProductDetails
        key={`${product.id}:${initialVariantId ?? ""}`}
        product={product}
        initialVariantId={initialVariantId}
      />
    </main>
  );
}
