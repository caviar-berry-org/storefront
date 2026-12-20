import { AdminLink } from "@/components/staff/admin-link";
import { AdminSectionTabs } from "@/components/staff/admin-section-tabs";
import { CatalogList } from "@/components/staff/catalog/catalog-list";
import styles from "@/components/staff/catalog/catalog.module.css";
import { getAdminSection } from "@/components/staff/navigation";
import { StaffNotice } from "@/components/staff/staff-feedback";
import { StaffHeading } from "@/components/staff/staff-heading";
import { StaffHelp } from "@/components/staff/staff-help";
import { StaffIcon } from "@/components/staff/staff-icon";
import staffStyles from "@/components/staff/staff.module.css";
import { StatusBadge } from "@/components/staff/status-badge";
import { kyivDate } from "@/domain/inquiry";
import { catalogStaffCopy as catalog } from "@/i18n/catalog-staff-uk";
import { promoStaffCopy as copy } from "@/i18n/promo-staff-uk";
import { staffCopy } from "@/i18n/staff-uk";
import { catalogStaff } from "@/lib/server/catalog/access";
import { promoEnabled } from "@/lib/server/catalog/promo-enabled";
import {
  readPromoEditorCampaign,
  readPromoEditorSets,
} from "@/lib/server/catalog/promo-editor";
import { requireStaffSession } from "@/lib/server/staff-session";

export { metadata } from "../catalog-page";

const root = "/admin/products/promo-sets";

export default async function PromoSetsPage() {
  await requireStaffSession();
  if (!(await catalogStaff()))
    return <p role="alert">{catalog.errors.denied}</p>;
  const [campaign, initial] = await Promise.all([
    readPromoEditorCampaign().catch(() => null),
    readPromoEditorSets().catch(() => null),
  ]);
  const route = getAdminSection(["products", "promo-sets"])!;
  const today = kyivDate();
  const state = !campaign?.published
    ? "inactive"
    : today < campaign.startsOn
      ? "scheduled"
      : today > campaign.endsOn
        ? "ended"
        : "active";
  return (
    <>
      <StaffHeading title={staffCopy.sections.products} />
      <AdminSectionTabs section={route.section} selected="promo-sets" />
      {campaign ? (
        <section aria-label={copy.campaign} className={styles.campaignSummary}>
          <div>
            <div className={styles.campaignTitle}>
              <h2>{copy.campaign}</h2>
              <StatusBadge tone={state === "active" ? "active" : "closed"}>
                {copy[state]}
              </StatusBadge>
            </div>
            <p>
              <time dateTime={campaign.startsOn}>
                {displayDate(campaign.startsOn)}
              </time>
              {" – "}
              <time dateTime={campaign.endsOn}>
                {displayDate(campaign.endsOn)}
              </time>
            </p>
            {!promoEnabled() && <p className={styles.muted}>{copy.gate}</p>}
          </div>
          <div className={styles.controls}>
            <AdminLink
              className={styles.button}
              href={root + "/campaign/results"}
            >
              Результати кампанії
            </AdminLink>
            <AdminLink href={root + "/campaign"} className={styles.button}>
              {copy.editCampaign}
            </AdminLink>
          </div>
        </section>
      ) : (
        <StaffNotice message={catalog.errors.unavailable} guidance="retry">
          <form action={root} method="get">
            <button type="submit" className={styles.button}>
              {catalog.retry}
            </button>
          </form>
        </StaffNotice>
      )}
      <StaffHeading
        level="h2"
        title={copy.title}
        tools={
          <div className={staffStyles.recordTools}>
            <AdminLink className={styles.primary} href={root + "/new"}>
              <StaffIcon name="add" />
              {copy.add}
            </AdminLink>
            <StaffHelp label={copy.buildable} text={copy.buildableHelp} />
          </div>
        }
      />
      <CatalogList kind="promo-sets" initial={initial} />
    </>
  );
}

function displayDate(date: string) {
  return date.split("-").reverse().join(".");
}
