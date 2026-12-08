import { ConsentLink } from "@/components/store/consent/consent-link";
import type { LegalContent } from "@/content/legal";
import { contacts } from "@/content/contacts";
import { ui } from "@/components/ui/styles";
import { getTranslator } from "@/i18n";
import { documentLanguage, localizedPath, type Locale } from "@/i18n/routing";
import Link from "next/link";
import { PageVisit } from "./page-visit";
const anchorOffset = { scrollMarginTop: "calc(var(--hdr-h) + 24px)" };
const body = `b-p ${ui.bP}`;
const heading = "mb-3 [font-family:var(--b-cond)] text-[27px]";

export function LegalPage({
  content,
  locale,
}: {
  content: LegalContent;
  locale: Locale;
}) {
  const label = getTranslator(locale);
  const revision = new Intl.DateTimeFormat(
    locale === "ua" ? "uk-UA" : "en-GB",
    {
      dateStyle: "long",
      timeZone: "UTC",
    },
  ).format(new Date(content.revision));
  return (
    <main
      id="main-content"
      lang={documentLanguage(locale)}
      className="mx-auto max-w-[880px] px-6 pt-[calc(var(--hdr-h)_+_60px)] pb-20"
    >
      <PageVisit />
      <h1
        className={`b-h2 ${ui.bH2} mb-8 [overflow-wrap:anywhere] max-[480px]:text-[clamp(20px,7vw,32px)]`}
      >
        {content.title}
      </h1>
      {content.sections.map((section) => (
        <section
          id={section.id}
          style={anchorOffset}
          className="mt-7 space-y-3"
          key={section.title}
        >
          {section.title && <h2 className={heading}>{section.title}</h2>}
          {section.paragraphs.map((paragraph) =>
            typeof paragraph === "string" ? (
              <p className={body} key={paragraph}>
                {paragraph}
              </p>
            ) : (
              <div
                key={paragraph.id}
                id={paragraph.id}
                style={anchorOffset}
                className="space-y-3"
              >
                <p className={body}>{paragraph.text}</p>
                <ul className={`${body} list-disc space-y-2 ps-5`}>
                  {paragraph.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
                <p className={body}>{paragraph.conclusion}</p>
                {paragraph.id === "cookies" && (
                  <ConsentLink className={`b-link ${ui.bLink}`} />
                )}
              </div>
            ),
          )}
        </section>
      ))}
      <section className="mt-7">
        <h2 className={heading}>{label("legal.contact")}</h2>
        <address className={`b-p ${ui.bP} flex flex-wrap gap-x-4 not-italic`}>
          <a href={`mailto:${contacts.email}`}>{contacts.email}</a>
          <a href={`tel:${contacts.phones[0].tel}`}>
            {contacts.phones[0].display}
          </a>
        </address>
      </section>
      <Link className={`b-link ${ui.bLink} mt-8`} href={localizedPath(locale)}>
        {label("common.home")}
      </Link>
      <p className="mt-5 text-sm text-[var(--muted)]">
        <time dateTime={content.revision}>
          {label("legal.revision", { date: revision })}
        </time>
      </p>
    </main>
  );
}
