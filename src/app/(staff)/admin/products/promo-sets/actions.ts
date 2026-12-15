"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { validCatalogId } from "@/domain/managed-catalog";
import { catalogStaff } from "@/lib/server/catalog/access";
import {
  knownCatalogError,
  type CatalogMutationResult,
} from "@/lib/server/catalog/mutation-errors";
import {
  changePromoEditorVisibility,
  savePromoCampaign,
  savePromoEditorSet,
} from "@/lib/server/catalog/promo-editor";
import { refreshCatalog } from "@/lib/server/catalog/storefront";
import { deliverMailJobs, queueRestockMail } from "@/lib/server/mail/jobs";

const root = "/admin/products/promo-sets";
function validRevision(revision: number) {
  return Number.isSafeInteger(revision) && revision >= 0;
}

function refreshPromoSets() {
  refreshCatalog("promo-sets");
  revalidatePath(root);
  revalidatePath("/admin/products/archive");
  revalidatePath(root + "/[id]", "page");
  revalidatePath("/[locale]", "layout");
  after(async () => {
    await queueRestockMail();
    await deliverMailJobs();
  });
}

export async function savePromoCampaignAction(
  revision: number,
  form: FormData,
): Promise<CatalogMutationResult> {
  const staff = await catalogStaff();
  if (!staff) return { error: "denied" };
  if (!validRevision(revision) || !(form instanceof FormData))
    return { error: "invalid" };
  try {
    await savePromoCampaign(form, revision, staff.uid);
  } catch (error) {
    return knownCatalogError(error) ?? { error: "unavailable" };
  }
  refreshPromoSets();
  return { id: "campaign" };
}

export async function savePromoSetAction(
  id: string | null,
  revision: number,
  form: FormData,
): Promise<CatalogMutationResult> {
  const staff = await catalogStaff();
  if (!staff) return { error: "denied" };
  if (
    (id !== null && !validCatalogId(id)) ||
    !validRevision(revision) ||
    !(form instanceof FormData)
  )
    return { error: "invalid" };
  const recordId = id ?? randomUUID();
  try {
    await savePromoEditorSet(recordId, id !== null, revision, form, staff.uid);
  } catch (error) {
    return knownCatalogError(error) ?? { error: "unavailable" };
  }
  refreshPromoSets();
  return { id: recordId };
}

export async function changePromoSetVisibilityAction(
  id: string,
  revision: number,
  operation: "hide" | "restore" | "delete",
): Promise<CatalogMutationResult> {
  const staff = await catalogStaff();
  if (!staff) return { error: "denied" };
  if (
    !validCatalogId(id) ||
    !validRevision(revision) ||
    !["hide", "restore", "delete"].includes(operation)
  )
    return { error: "invalid" };
  try {
    await changePromoEditorVisibility(id, revision, operation, staff.uid);
  } catch (error) {
    return knownCatalogError(error) ?? { error: "unavailable" };
  }
  refreshPromoSets();
  return { id };
}
