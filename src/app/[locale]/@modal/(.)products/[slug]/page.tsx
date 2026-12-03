import { notFound } from "next/navigation";
import { requestedVariantId } from "@/domain/catalog";
import { isLocale } from "@/i18n/routing";
import { storefrontCaviar } from "@/lib/server/catalog/storefront";
import { ProductModal } from "@/components/store/product-modal";
export default async function ModalPage({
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
  return <ProductModal product={product} initialVariantId={initialVariantId} />;
}
