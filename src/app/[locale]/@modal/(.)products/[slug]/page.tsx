import { requestedVariantId } from "@/domain/catalog";
import {
  generateProductMetadata,
  storefrontProduct,
} from "@/lib/server/catalog/product-page";
import { ProductModal } from "@/components/store/product-modal";

export const generateMetadata = generateProductMetadata;

export default async function ModalPage({
  params,
  searchParams,
}: PageProps<"/[locale]/products/[slug]">) {
  const { product } = await storefrontProduct(params);
  const initialVariantId = requestedVariantId(
    product,
    (await searchParams).variant,
  );
  return <ProductModal product={product} initialVariantId={initialVariantId} />;
}
