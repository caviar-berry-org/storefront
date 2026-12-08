"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslator } from "@/i18n/client";
import { useConsent } from "./consent-provider";

function SettingsButton() {
  const t = useTranslator();
  const { open } = useConsent();
  if (useSearchParams().has("static")) return null;
  return (
    <button
      className="consent-link"
      type="button"
      onClick={(event) => open(event.currentTarget)}
    >
      {t("consent.settings")}
    </button>
  );
}

export function ConsentLink() {
  return (
    <Suspense fallback={null}>
      <SettingsButton />
    </Suspense>
  );
}
