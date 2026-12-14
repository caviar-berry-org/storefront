import "server-only";
import { revalidateTag } from "next/cache";
import type { PublishedCatalogKind } from "@/domain/managed-catalog";

export const catalogTag = (kind: PublishedCatalogKind) =>
  `store-catalog-${kind}`;

// Route handlers cannot use updateTag. Outside a request nothing is cached to mark.
export function markCatalogStale(kind: PublishedCatalogKind) {
  try {
    revalidateTag(catalogTag(kind), "max");
  } catch {}
}
