"use client";

import type { ComponentProps } from "react";
import { StorefrontLink } from "../storefront-link";
import { useStore } from "../store-provider";

export function HeroCatalogLink({
  ...props
}: Omit<ComponentProps<typeof StorefrontLink>, "section">) {
  const { sets } = useStore();
  return (
    <StorefrontLink {...props} section={sets.length ? "promo-sets" : "ikra"} />
  );
}
