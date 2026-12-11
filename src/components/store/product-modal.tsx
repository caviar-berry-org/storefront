"use client";
import { useRouter } from "next/navigation";
import { useLocale } from "@/i18n/client";
import type { Product } from "@/domain/catalog";
import { Dialog } from "@/components/ui/dialog";
import { Header } from "./header";
import { ProductDetails } from "./product-details";
export function ProductModal({
  product,
  initialVariantId,
}: {
  product: Product;
  initialVariantId?: string;
}) {
  const router = useRouter();
  const locale = useLocale();
  return (
    <Dialog
      id="pmodal"
      header={<Header modal />}
      title={product.name}
      className="pm-b-mode"
      onClose={() => router.back()}
    >
      <ProductDetails
        key={`${locale}:${product.id}:${initialVariantId ?? ""}`}
        product={product}
        initialVariantId={initialVariantId}
        heading="h2"
      />
    </Dialog>
  );
}
