"use client";

import type { ReactNode } from "react";
import { useStore } from "../store-provider";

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
