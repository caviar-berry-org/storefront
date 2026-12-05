import { settingsCopy } from "@/i18n/settings-staff-uk";
import { AdminSectionTabs } from "../admin-section-tabs";
import { getAdminSection } from "../navigation";
import { StaffHeading } from "../staff-heading";
import { StaffHelp } from "../staff-help";
import styles from "./settings.module.css";

const copy = settingsCopy.services;
type Service = {
  title: string;
  summary: string;
  help: string;
  links: readonly { label: string; href: string }[];
  warning?: string;
};

function ServiceLinks({ links }: { links: Service["links"] }) {
  return (
    <div className={styles.serviceLinks}>
      {links.map((link) => (
        <a
          key={link.href}
          href={link.href}
          {...(link.href.startsWith("http") && {
            target: "_blank",
            rel: "noopener noreferrer",
          })}
        >
          {link.label}
        </a>
      ))}
    </div>
  );
}

function ServiceCard({ service }: { service: Service }) {
  return (
    <section className={styles.service}>
      <header>
        <h3>{service.title}</h3>
        <StaffHelp label={service.title} text={service.help} compact />
      </header>
      <p>{service.summary}</p>
      {service.warning && (
        <p className={styles.keyWarning}>{service.warning}</p>
      )}
      {service.links.length > 0 && <ServiceLinks links={service.links} />}
    </section>
  );
}

function ServiceGrid({
  widgets,
}: {
  widgets: readonly (Service & { id: string })[];
}) {
  return (
    <div className={styles.services}>
      {widgets.map((widget) => (
        <ServiceCard key={widget.id} service={widget} />
      ))}
    </div>
  );
}

export function ServiceDirectory() {
  return (
    <>
      <StaffHeading
        title={copy.title}
        tools={<StaffHelp label={copy.help} text={copy.helpText} />}
      />
      <AdminSectionTabs
        section={getAdminSection(["settings"])!.section}
        selected="services"
      />
      <div className={styles.page}>
        <ServiceGrid widgets={copy.widgets} />
        {copy.groups.map((group) => (
          <section key={group.title} className={styles.serviceGroup}>
            <h2 className={styles.membersTitle}>{group.title}</h2>
            <ServiceGrid widgets={group.widgets} />
          </section>
        ))}
        <ServiceCard service={copy.documentation} />
        <ServiceCard service={copy.board} />
      </div>
    </>
  );
}
