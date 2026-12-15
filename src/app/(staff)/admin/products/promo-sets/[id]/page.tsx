import { notFound } from "next/navigation";
import { StaffRecord } from "@/components/staff/staff-record";
import { StaffNotice } from "@/components/staff/staff-feedback";
import { PromoCampaignEditor } from "@/components/staff/catalog/promo-campaign-editor";
import { PromoEditor } from "@/components/staff/catalog/promo-editor";
import styles from "@/components/staff/catalog/catalog.module.css";
import { validCatalogId } from "@/domain/managed-catalog";
import { catalogStaffCopy as catalog } from "@/i18n/catalog-staff-uk";
import { promoStaffCopy as copy } from "@/i18n/promo-staff-uk";
import { catalogStaff } from "@/lib/server/catalog/access";
import {
  readPromoEditorCampaign,
  readPromoEditorInventory,
  readPromoEditorSet,
} from "@/lib/server/catalog/promo-editor";
import { requireStaffSession } from "@/lib/server/staff-session";

const root = "/admin/products/promo-sets";

export default async function PromoEditorPage({
  params,
  searchParams,
}: PageProps<"/admin/products/promo-sets/[id]">) {
  await requireStaffSession();
  if (!(await catalogStaff()))
    return <p role="alert">{catalog.errors.denied}</p>;
  const { id } = await params;
  if (!validCatalogId(id)) notFound();
  const { from } = await searchParams;
  const back = {
    href:
      from === "archive" && id !== "new" && id !== "campaign"
        ? "/admin/products/archive?kind=promo-sets"
        : root,
    label: catalog.back,
  };
  const retry = (
    <StaffNotice message={catalog.errors.unavailable} guidance="retry">
      <a
        className={styles.button}
        href={`${root}/${id}${from === "archive" ? "?from=archive" : ""}`}
      >
        Повторити
      </a>
    </StaffNotice>
  );
  if (id === "campaign") {
    const campaign = await readPromoEditorCampaign().catch(() => null);
    return (
      <StaffRecord back={back} title={copy.editCampaign}>
        {campaign ? (
          <PromoCampaignEditor campaign={campaign} back={root} />
        ) : (
          retry
        )}
      </StaffRecord>
    );
  }
  const result = await Promise.all([
    id === "new" ? null : readPromoEditorSet(id),
    readPromoEditorInventory(),
  ]).catch(() => null);
  if (!result)
    return (
      <StaffRecord back={back} title={copy.title}>
        {retry}
      </StaffRecord>
    );
  const [record, packs] = result;
  if (id !== "new" && !record) notFound();
  return (
    <StaffRecord back={back} title={record?.data.name.ua ?? copy.add}>
      <PromoEditor
        record={record ?? undefined}
        packs={packs}
        back={back.href}
      />
    </StaffRecord>
  );
}
