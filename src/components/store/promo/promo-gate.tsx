"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { cartEcommerceItems } from "@/domain/ecommerce";
import { useLocale } from "@/i18n/client";
import { ecommerceReporter, useEcommercePage } from "../google-analytics";
import { useStore } from "../store-provider";

export function PromoDetailView({
  variantId,
  version,
  priceMinor,
}: {
  variantId: string;
  version: string;
  priceMinor: number;
}) {
  const locale = useLocale();
  const { sets, overlay } = useStore();
  const set = sets.find(
    (row) =>
      row.variantId === variantId &&
      row.version === version &&
      row.priceMinor === priceMinor,
  );
  const page = useEcommercePage();
  const viewed = useRef<typeof page>(undefined);
  const covered = overlay?.type === "cart" || overlay?.type === "checkout";
  useEffect(() => {
    if (
      !set ||
      covered ||
      page?.pathname !== `/${locale}/promo-sets/${set.id}` ||
      viewed.current === page
    )
      return;
    const report = ecommerceReporter();
    if (!report) return;
    let visible = true;
    report(
      "view_item",
      cartEcommerceItems([{ variantId, quantity: 1 }], [], [set]),
      () => {
        if (!visible) return false;
        viewed.current = page;
        return true;
      },
    );
    return () => {
      visible = false;
    };
  }, [covered, locale, page, set, variantId]);
  return null;
}

export function PromoGate({
  id,
  version,
  exclude,
  children,
}: {
  id?: string;
  version?: string;
  exclude?: string;
  children: ReactNode;
}) {
  const { sets } = useStore();
  const visible = sets.some((set) =>
    id
      ? set.variantId === id && set.version === version
      : set.variantId !== exclude,
  );
  return visible ? children : null;
}
