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
  const { from, copy: source } = await searchParams;
  if (
    source !== undefined &&
    (id !== "new" ||
      !validCatalogId(source) ||
      source === "campaign" ||
      source === "new")
  )
    notFound();
  const sourceId = id === "new" ? source : id;
  const query = new URLSearchParams();
  if (source) query.set("copy", source);
  if (from === "archive") query.set("from", "archive");
  const back = {
    href:
      from === "archive" && sourceId && id !== "campaign"
        ? "/admin/products/archive?kind=promo-sets"
        : root,
    label: catalog.back,
  };
  const retry = (
    <StaffNotice message={catalog.errors.unavailable} guidance="retry">
      <a
        className={styles.button}
        href={`${root}/${id}${query.size ? "?" + query : ""}`}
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
    sourceId ? readPromoEditorSet(sourceId) : null,
    readPromoEditorInventory(),
  ]).catch(() => null);
  if (!result)
    return (
      <StaffRecord back={back} title={copy.title}>
        {retry}
      </StaffRecord>
    );
  const [record, packs] = result;
  if (sourceId && !record) notFound();
  return (
    <StaffRecord
      back={back}
      title={
        source && record
          ? `Копія «${record.data.name.ua}»`
          : (record?.data.name.ua ?? copy.add)
      }
    >
      <PromoEditor
        key={source ? "copy-" + source : id}
        record={source ? undefined : (record ?? undefined)}
        template={source ? record?.data : undefined}
        packs={packs}
        back={back.href}
      />
    </StaffRecord>
  );
}
