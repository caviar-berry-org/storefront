import "server-only";
import { revalidateTag } from "next/cache";
import type { CatalogKind } from "@/domain/managed-catalog";

export const catalogTag = (kind: CatalogKind) => `store-catalog-${kind}`;

// Route handlers cannot use updateTag. Outside a request nothing is cached to mark.
export function markCatalogStale(kind: CatalogKind) {
  try {
    revalidateTag(catalogTag(kind), "max");
  } catch {}
}
