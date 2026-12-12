"use client";
import { BrandEmblem } from "@/components/ui/brand-emblem";
import { ui } from "@/components/ui/styles";
import { useLocale, useTranslator } from "@/i18n/client";
import { localizedPath } from "@/i18n/routing";
import Link from "next/link";
import { useEffect, useState } from "react";
import { lastStorefrontPageKey } from "./page-visit";

export function StatusPage({ code }: { code: "404" | "500" }) {
  const t = useTranslator();
  const home = localizedPath(useLocale());
  const isError = code === "500";
  const [remaining, setRemaining] = useState(isError ? 10 : 12);
  const [paused, setPaused] = useState(false);
  const finished = remaining === 0;

  useEffect(() => {
    if (paused || finished) return;
    const timer = window.setInterval(
      () => setRemaining((seconds) => Math.max(0, seconds - 1)),
      1000,
    );
    return () => clearInterval(timer);
  }, [paused, finished]);

  useEffect(() => {
    if (!finished || paused) return;
    let destination = home;
    try {
      const stored = sessionStorage.getItem(lastStorefrontPageKey);
      if (
        stored &&
        /^\/(?:ua|en)(?:\/(?:products\/[a-z0-9-]+|privacy|terms|offer))?$/.test(
          stored,
        ) &&
        (stored === home || stored.startsWith(home + "/")) &&
        stored !== location.pathname
      ) {
        // A previously successful page may have stopped working.
        sessionStorage.removeItem(lastStorefrontPageKey);
        destination = stored;
      }
    } catch {
      /* Home is always a safe fallback. */
    }
    if (destination !== location.pathname) location.replace(destination);
  }, [finished, home, paused]);

  if (isError) {
    return (
      <main id="main-content" className="status-page status-page--error">
        <a className="status-emblem" href={home}>
          <BrandEmblem eager />
        </a>
        <div className="status-message">
          <p className="status-code">{code}</p>
          <h1>{t("globalError.heading1")}</h1>
        </div>
        <div className="status-recovery">
          <a className={`b-link ${ui.bLink}`} href={home}>
            {t("common.home")}
          </a>
          <p className="return-countdown">
            {finished
              ? t("globalError.finished")
              : t("statusPage.text2", { value1: remaining })}
          </p>
        </div>
      </main>
    );
  }

  return (
    <main id="main-content" className="status-page">
      <span className={`b-label ${ui.bLabel}`}>{t("brand.name")}</span>
      <p className="status-code" aria-hidden="true">
        {code}
      </p>
      <h1 className={`b-h2 ${ui.bH2}`}>{t("notFound.title1")}</h1>
      <p className={`b-p ${ui.bP}`}>{t("notFound.description1")}</p>
      <div className="status-actions">
        <Link className={`b-link ${ui.bLink}`} href={home}>
          {t("common.home")}
        </Link>
      </div>
      <div className="return-countdown">
        <p>
          {finished
            ? t("statusPage.finished")
            : paused
              ? t("statusPage.text1")
              : t("statusPage.text2", { value1: remaining })}
        </p>
        {!finished && (
          <button
            type="button"
            className={`b-link ${ui.bLink}`}
            onClick={() => setPaused(!paused)}
          >
            {paused ? t("statusPage.text3") : t("statusPage.text4")}
          </button>
        )}
      </div>
    </main>
  );
}
