"use client";

import Link from "next/link";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { ui } from "@/components/ui/styles";
import { consentCategories } from "@/domain/consent";
import { useLocale, useTranslator } from "@/i18n/client";
import { localizedPath } from "@/i18n/routing";
import { useConsent } from "./consent-provider";

const stackedQuery = "(max-width: 360px)";
const isStacked = () => matchMedia(stackedQuery).matches;
function subscribeWidth(update: () => void) {
  const query = matchMedia(stackedQuery);
  query.addEventListener("change", update);
  return () => query.removeEventListener("change", update);
}

export default function CookieBanner({
  manual,
  preferences,
  collapse,
}: {
  manual: boolean;
  preferences: boolean;
  collapse: () => void;
}) {
  const { consent, accept, reject, purchaseAvailable } = useConsent();
  const t = useTranslator();
  const locale = useLocale();
  const stacked = useSyncExternalStore(subscribeWidth, isStacked, () => false);
  const panel = useRef<HTMLElement>(null);
  const collapseRef = useRef(collapse);
  useLayoutEffect(() => {
    collapseRef.current = collapse;
  });
  useLayoutEffect(() => {
    const element = panel.current!;
    if (manual) element.focus({ preventScroll: true });
    const style = document.documentElement.style;
    const measure = () =>
      style.setProperty("--consent-h", `${element.offsetHeight}px`);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      observer.disconnect();
      style.removeProperty("--consent-h");
    };
  }, [manual, preferences]);

  useEffect(() => {
    const origin = window.scrollY;
    function scroll() {
      const element = panel.current;
      if (
        Math.abs(window.scrollY - origin) <= window.innerHeight ||
        document.querySelector("dialog[open]") ||
        element?.dataset.preferences === "true" ||
        element?.contains(document.activeElement) ||
        (matchMedia("(hover: hover) and (pointer: fine)").matches &&
          element?.matches(":hover"))
      )
        return;
      collapseRef.current();
    }
    function escape(event: KeyboardEvent) {
      if (
        event.key === "Escape" &&
        !event.defaultPrevented &&
        !document.querySelector("dialog[open]") &&
        !document.querySelector(
          '.floating-contact button[aria-expanded="true"]',
        )
      )
        collapseRef.current();
    }
    window.addEventListener("scroll", scroll, { passive: true });
    document.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("scroll", scroll);
      document.removeEventListener("keydown", escape);
    };
  }, []);

  const acceptButton = (
    <button
      key="accept"
      type="button"
      className="btn btn--sm btn--fill"
      onClick={accept}
    >
      {t("consent.acceptAll")}
    </button>
  );
  const rejectButton = (
    <button key="reject" type="button" className="btn btn--sm" onClick={reject}>
      {t("consent.rejectAll")}
    </button>
  );
  return (
    <section
      ref={panel}
      className="cookie-banner"
      id="cookie-banner"
      role="region"
      data-preferences={preferences}
      aria-labelledby="cookie-title"
      tabIndex={-1}
    >
      <h2 id="cookie-title">{t("consent.title")}</h2>
      {manual && (
        <button
          type="button"
          className="cookie-close"
          aria-label={t("consent.close")}
          onClick={collapse}
        >
          ×
        </button>
      )}
      <p>
        {t(
          preferences
            ? "consent.preferences"
            : purchaseAvailable
              ? "consent.bodyWithPurchases"
              : "consent.body",
        )}{" "}
        <Link
          href={localizedPath(locale, "/offer#cookies")}
          className={ui.draftUnderline}
        >
          {t("consent.details")}
        </Link>
      </p>
      {consent && (
        <p className="cookie-current">
          {t(
            consent.analytics &&
              consent.marketing &&
              (!purchaseAvailable || consent.purchaseGrant)
              ? "consent.allowed"
              : consent.analytics || consent.marketing
                ? "consent.partial"
                : "consent.declined",
          )}
        </p>
      )}
      {preferences ? (
        <CookiePreferences key={consent?.decidedAt} />
      ) : (
        <div className="cookie-actions" data-stacked={stacked}>
          {stacked
            ? [acceptButton, rejectButton]
            : [rejectButton, acceptButton]}
        </div>
      )}
    </section>
  );
}

function CookiePreferences() {
  const { consent, save, purchaseAvailable } = useConsent();
  const t = useTranslator();
  const [selection, setSelection] = useState(() => ({
    analytics: consent?.analytics ?? false,
    marketing: consent?.marketing ?? false,
    purchase: Boolean(consent?.purchaseGrant),
  }));
  return (
    <form
      className="cookie-preferences"
      onSubmit={(event) => {
        event.preventDefault();
        save(selection);
      }}
    >
      <fieldset>
        <legend className="sr-only">{t("consent.settings")}</legend>
        {consentCategories.map((category) => (
          <label key={category} className="check cookie-option">
            <input
              type="checkbox"
              checked={selection[category]}
              onChange={(event) => {
                setSelection({
                  ...selection,
                  [category]: event.currentTarget.checked,
                  ...(category === "analytics" &&
                    !event.currentTarget.checked && { purchase: false }),
                });
              }}
            />
            {t(`consent.${category}`)}
          </label>
        ))}
        {purchaseAvailable && (
          <label className="check cookie-option">
            <input
              type="checkbox"
              checked={selection.purchase}
              disabled={!selection.analytics}
              onChange={(event) =>
                setSelection({
                  ...selection,
                  purchase: event.currentTarget.checked,
                })
              }
            />
            {t("consent.purchase")}
          </label>
        )}
      </fieldset>
      <button type="submit" className="btn btn--sm">
        {t("consent.save")}
      </button>
    </form>
  );
}
