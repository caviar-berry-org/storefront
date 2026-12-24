import { isEmail, normalizeInquiryPhone } from "./contact.ts";
import type { Product } from "./catalog.ts";
import { parseMinor } from "./managed-catalog.ts";

export function giftReceiptMinor(amount: unknown) {
  if (typeof amount !== "string" || amount.length > 24) return null;
  const value = amount.trim();
  return parseMinor(
    /^\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?:[.,]\d{1,2})?$/.test(value)
      ? value.replaceAll(/\s/g, "")
      : value,
  );
}

export const isInquiryId = (id: string) => /^[a-z0-9-]{36}$/i.test(id);

export function restockProductLabel(product: Product, variantId?: string) {
  if (!variantId) return product.name;
  const pack = product.variants.find((variant) => variant.id === variantId);
  return pack ? `${product.name} · ${pack.weightGrams} г` : undefined;
}

export const inquiryCategories = [
  "contact",
  "corporate",
  "gifts",
  "restock",
] as const;
export type InquiryCategory = (typeof inquiryCategories)[number];
export const inquiryStatuses = [
  "new",
  "viewed",
  "working",
  "processed",
  "completed",
  "cancelled",
] as const;
export type InquiryStatus = (typeof inquiryStatuses)[number];
export function statusesForInquiry(
  category: InquiryCategory,
  canComplete = true,
) {
  return inquiryStatuses.filter(
    (status) => status !== "completed" || (category === "gifts" && canComplete),
  );
}
export function inquiryCategory(data: {
  kind?: unknown;
  targetId?: unknown;
}): InquiryCategory {
  return data.kind === "notify"
    ? "restock"
    : data.kind === "write"
      ? "contact"
      : data.targetId === "corp"
        ? "corporate"
        : "gifts";
}
export function inquirySearch(value: string) {
  if (!value.trim()) return "";
  return isEmail(value)
    ? value.trim().toLowerCase()
    : normalizeInquiryPhone(value);
}
export type InquiryCursor = { id: string; createdAt: number };
export type InquiryRecord = {
  id: string;
  category: InquiryCategory;
  name: string;
  contact: string;
  subject: string;
  comment: string;
  date: string;
  targetId: string | null;
  variantId: string | null;
  customerId: string | null;
  status: InquiryStatus;
  canComplete: boolean;
  completedGiftTotalMinor?: number;
  createdAt: number;
  revision: number;
  mail: string;
};
export type InquiryPage = { rows: InquiryRecord[]; next: InquiryCursor | null };

export function inquiryInventoryHref(
  row: Pick<InquiryRecord, "id" | "category" | "targetId" | "variantId">,
) {
  const gift =
    row.category === "restock" && row.targetId?.startsWith("gifts/")
      ? row.targetId.slice(6)
      : null;
  if (gift && /^[a-z0-9-]{1,100}$/.test(gift))
    return (
      "/admin/products/inventory?gift=" +
      encodeURIComponent(gift) +
      "&fromInquiry=" +
      encodeURIComponent(row.id) +
      "&inquiryCategory=restock"
    );
  if (
    !row.targetId ||
    !/^[a-z0-9-]{1,100}$/.test(row.targetId) ||
    !["gifts", "restock"].includes(row.category)
  )
    return null;
  const origin = `fromInquiry=${encodeURIComponent(row.id)}&inquiryCategory=${row.category}`;
  if (row.category === "gifts")
    return `/admin/products/inventory?gift=${encodeURIComponent(row.targetId)}&${origin}`;
  return row.variantId && /^[a-z0-9-]{1,100}$/.test(row.variantId)
    ? `/admin/products/inventory/${row.targetId}/${row.variantId}?${origin}`
    : `/admin/products/inventory?product=${encodeURIComponent(row.targetId)}&${origin}`;
}
