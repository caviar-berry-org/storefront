import { AdminLink } from "@/components/staff/admin-link";
import { AdminSectionTabs } from "@/components/staff/admin-section-tabs";
import { getAdminSection } from "@/components/staff/navigation";
import { StaffNotice } from "@/components/staff/staff-feedback";
import { StaffHeading } from "@/components/staff/staff-heading";
import { StatusBadge } from "@/components/staff/status-badge";
import { CatalogGroup } from "@/components/staff/catalog/catalog-group";
import { StaffHelp } from "@/components/staff/staff-help";
import { promoCapacity } from "@/domain/promo-sets";
import { validCatalogId } from "@/domain/managed-catalog";
import styles from "@/components/staff/catalog/catalog.module.css";
import { kyivDate } from "@/domain/inquiry";
import { catalogStaffCopy as catalog } from "@/i18n/catalog-staff-uk";
import { promoStaffCopy as copy } from "@/i18n/promo-staff-uk";
import { staffCopy } from "@/i18n/staff-uk";
import { formatMoney } from "@/lib/format-money";
import { catalogStaff } from "@/lib/server/catalog/access";
import { promoEnabled } from "@/lib/server/catalog/promo-enabled";
import {
  readPromoEditorCampaign,
  readPromoEditorInventory,
  readPromoEditorSets,
} from "@/lib/server/catalog/promo-editor";
import { requireStaffSession } from "@/lib/server/staff-session";

const root = "/admin/products/promo-sets";

export default async function PromoSetsPage({
  searchParams,
}: {
  searchParams: Promise<{ after?: string }>;
}) {
  await requireStaffSession();
  if (!(await catalogStaff()))
    return <p role="alert">{catalog.errors.denied}</p>;
  const { after } = await searchParams;
  const [rank, id] = typeof after === "string" ? after.split(":") : [];
  const cursor =
    validCatalogId(id) && rank && Number.isSafeInteger(Number(rank))
      ? { rank: Number(rank), id }
      : undefined;
  const snapshot = await Promise.all([
    readPromoEditorCampaign(),
    readPromoEditorSets(cursor),
    readPromoEditorInventory(),
  ]).catch(() => null);
  const route = getAdminSection(["products", "promo-sets"])!;
  const today = kyivDate();
  return (
    <>
      <StaffHeading title={staffCopy.sections.products} />
      <AdminSectionTabs section={route.section} selected="promo-sets" />
      <StaffHeading
        level="h2"
        title={copy.title}
        tools={
          <AdminLink className={styles.primary} href={root + "/new"}>
            {copy.add}
          </AdminLink>
        }
      />
      {snapshot ? (
        (() => {
          const [campaign, { records: rows, next }, packs] = snapshot;
          const available = new Map(
            packs.map((pack) => [pack.id, pack.available]),
          );
          const state = !campaign.published
            ? "inactive"
            : today < campaign.startsOn
              ? "scheduled"
              : today > campaign.endsOn
                ? "ended"
                : "active";
          return (
            <>
              <CatalogGroup
                title={copy.campaign}
                badge={
                  <StatusBadge tone={state === "active" ? "active" : "closed"}>
                    {copy[state]}
                  </StatusBadge>
                }
                tools={
                  <AdminLink
                    href={root + "/campaign"}
                    className={styles.button}
                  >
                    {copy.editCampaign}
                  </AdminLink>
                }
              >
                <p>
                  {campaign.startsOn.split("-").reverse().join(".")} –{" "}
                  {campaign.endsOn.split("-").reverse().join(".")}
                </p>
                {!promoEnabled() && <p className={styles.muted}>{copy.gate}</p>}
              </CatalogGroup>
              {rows.length ? (
                <div className={styles.cards}>
                  {rows.map((row) => (
                    <article key={row.id} className={styles.card}>
                      <h3>
                        <AdminLink href={root + "/" + row.id}>
                          {row.data.name.ua}
                        </AdminLink>
                      </h3>
                      <div className={styles.controls}>
                        <StatusBadge tone={row.published ? "active" : "closed"}>
                          {row.published
                            ? copy.published
                            : row.everPublished
                              ? copy.hidden
                              : copy.draft}
                        </StatusBadge>
                        <strong>
                          {formatMoney(row.data.priceMinor, "ua")}
                        </strong>
                      </div>
                      <div className={styles.fieldTitle}>
                        <strong>
                          {copy.buildable} ·{" "}
                          {promoCapacity(row.data.items, available)}
                        </strong>
                        <StaffHelp
                          label={copy.buildable}
                          text={copy.buildableHelp}
                        />
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <p>{copy.empty}</p>
              )}
              {(cursor || next) && (
                <nav
                  className={styles.controls}
                  aria-label={staffCopy.pagination.label}
                >
                  {cursor && (
                    <AdminLink className={styles.button} href={root}>
                      На початок
                    </AdminLink>
                  )}
                  {next && (
                    <AdminLink
                      className={styles.button}
                      href={`${root}?after=${next.rank}:${next.id}`}
                    >
                      {staffCopy.pagination.next}
                    </AdminLink>
                  )}
                </nav>
              )}
            </>
          );
        })()
      ) : (
        <StaffNotice message={catalog.errors.unavailable} guidance="retry">
          <a className={styles.button} href={root}>
            Повторити
          </a>
        </StaffNotice>
      )}
    </>
  );
}
