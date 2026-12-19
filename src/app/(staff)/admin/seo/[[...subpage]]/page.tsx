import {
  AdminSectionPage,
  generateMetadata as sectionMetadata,
} from "../../section-page";
import { AdminLink } from "@/components/staff/admin-link";
import { AdminSectionTabs } from "@/components/staff/admin-section-tabs";
import { CatalogGroup } from "@/components/staff/catalog/catalog-group";
import { getAdminSection } from "@/components/staff/navigation";
import { UtmBuilder } from "@/components/staff/seo/utm-builder";
import styles from "@/components/staff/seo/seo.module.css";
import { StaffHeading } from "@/components/staff/staff-heading";
import { StaffHelp } from "@/components/staff/staff-help";
import { StatusBadge } from "@/components/staff/status-badge";
import sitemap from "@/app/sitemap";
import {
  analyticsWindow,
  isAnalyticsPeriod,
  type AnalyticsPeriod,
} from "@/domain/analytics-window";
import { ChannelReport } from "@/components/staff/seo/channel-report";
import { CookieReport } from "@/components/staff/seo/cookie-report";
import { queryChannelReport, queryConsentReport } from "../actions";
import { seoStaffCopy } from "@/i18n/seo-staff-uk";
import { site } from "@/lib/metadata";
import { requireStaffSession } from "@/lib/server/staff-session";

type Props = {
  params: Promise<{ subpage?: string[] }>;
  searchParams: Promise<{ period?: string | string[] }>;
};

function sectionProps({ params }: Props) {
  return { params: params.then((value) => ({ ...value, section: "seo" })) };
}

export function generateMetadata(props: Props) {
  return sectionMetadata(sectionProps(props));
}

function Tabs({ selected }: { selected: "moderation" | "utm" | "cookies" }) {
  return (
    <AdminSectionTabs
      section={getAdminSection(["seo"])!.section}
      selected={selected}
    />
  );
}

async function Moderation() {
  const copy = seoStaffCopy.moderation;
  const sitemapUrls = await sitemap()
    .then((entries) => entries.length)
    .catch(() => null);

  // Short state in the badge, the explanation beneath it: a sentence inside a
  // badge overflows its row and stops reading as a status at all.
  const checks: {
    label: string;
    state: string;
    tone: "done" | "problem" | "closed";
    detail: string;
  }[] = [
    {
      label: copy.checks.indexing,
      state: site.production ? copy.on : copy.off,
      tone: site.production ? "done" : "closed",
      detail: site.production
        ? copy.details.indexingOn
        : copy.details.indexingOff,
    },
    {
      label: copy.checks.canonical,
      state: copy.ready,
      tone: "done",
      detail: copy.details.canonical,
    },
    {
      label: copy.checks.sitemap,
      state: !site.production
        ? copy.hidden
        : sitemapUrls === null
          ? copy.unavailable
          : copy.published,
      tone: !site.production
        ? "closed"
        : sitemapUrls === null
          ? "problem"
          : "done",
      detail: !site.production
        ? copy.details.sitemapOff
        : sitemapUrls === null
          ? copy.details.sitemapUnavailable
          : copy.details.sitemapCount.replace("{count}", String(sitemapUrls)),
    },
    {
      label: copy.checks.robots,
      state: site.production ? copy.ready : copy.closedToBots,
      tone: site.production ? "done" : "closed",
      detail: site.production ? copy.details.robotsOn : copy.details.robotsOff,
    },
    {
      label: copy.checks.redirects,
      state: copy.ready,
      tone: "done",
      detail: copy.details.redirects,
    },
    {
      label: copy.checks.structured,
      state: copy.ready,
      tone: "done",
      detail: copy.details.structured,
    },
    {
      label: copy.checks.products,
      state: copy.ready,
      tone: "done",
      detail: copy.details.products,
    },
    {
      label: copy.checks.feed,
      state: site.production ? copy.published : copy.hidden,
      tone: site.production ? "done" : "closed",
      detail: site.production ? copy.details.feed : copy.details.feedOff,
    },
    {
      label: copy.checks.llms,
      state: site.production ? copy.published : copy.hidden,
      tone: site.production ? "done" : "closed",
      detail: site.production ? copy.details.llmsOn : copy.details.llmsOff,
    },
  ];

  return (
    <>
      <StaffHeading
        title={copy.title}
        tools={<StaffHelp label={copy.help} text={copy.helpText} />}
      />
      <Tabs selected="moderation" />
      <div className={styles.page}>
        <CatalogGroup title={copy.state}>
          <dl className={styles.checks}>
            {checks.map((check) => (
              <div key={check.label}>
                <dt>{check.label}</dt>
                <dd>
                  <StatusBadge tone={check.tone}>{check.state}</StatusBadge>
                </dd>
                <dd className={styles.detail}>{check.detail}</dd>
              </div>
            ))}
          </dl>
          <div className={styles.jumps}>
            <span>{copy.productsHint}</span>
            <AdminLink
              href="/admin/products/caviar"
              target="_blank"
              rel="noopener noreferrer"
            >
              {copy.openProducts}
            </AdminLink>
          </div>
        </CatalogGroup>
      </div>
    </>
  );
}

function Utm({ period }: { period: AnalyticsPeriod }) {
  const copy = seoStaffCopy.utm;

  return (
    <>
      <StaffHeading
        title={copy.title}
        tools={<StaffHelp label={copy.help} text={copy.helpText} />}
      />
      <Tabs selected="utm" />
      <div className={styles.page}>
        <ChannelReport
          initialWindow={analyticsWindow(period)}
          loadAction={queryChannelReport}
        />
        <CatalogGroup title={copy.builder}>
          <UtmBuilder origin={site.url.origin} />
        </CatalogGroup>
      </div>
    </>
  );
}

export default async function Page(props: Props) {
  const { subpage = [] } = await props.params;
  if (subpage.length <= 1) {
    const page = subpage[0] ?? "moderation";
    if (page === "cookies") {
      await requireStaffSession();
      const copy = seoStaffCopy.cookies;
      return (
        <>
          <StaffHeading title={copy.title} />
          <Tabs selected="cookies" />
          <div className={styles.page}>
            <p className={styles.note}>
              {copy.intro}{" "}
              <AdminLink
                href="/ua/offer#cookies"
                target="_blank"
                rel="noopener noreferrer"
              >
                {copy.offer}
              </AdminLink>
              .
            </p>
            <CookieReport loadAction={queryConsentReport} />
          </div>
        </>
      );
    }
    if (page === "moderation" || page === "utm") {
      await requireStaffSession();
      if (page !== "utm") return <Moderation />;
      const { period } = await props.searchParams;
      // Anything else in the query falls back to the shortest window.
      return <Utm period={isAnalyticsPeriod(period) ? period : "week"} />;
    }
  }
  return <AdminSectionPage {...sectionProps(props)} />;
}
