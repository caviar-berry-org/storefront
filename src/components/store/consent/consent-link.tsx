"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslator } from "@/i18n/client";
import { useConsent } from "./consent-provider";

function SettingsButton({ className }: { className: string }) {
  const t = useTranslator();
  const { open } = useConsent();
  if (useSearchParams().has("static")) return null;
  return (
    <button
      className={className}
      type="button"
      onClick={(event) => open(event.currentTarget, "settings")}
    >
      {t("consent.settings")}
    </button>
  );
}

export function ConsentLink({
  className = "consent-link",
}: {
  className?: string;
}) {
  return (
    <Suspense fallback={null}>
      <SettingsButton className={className} />
    </Suspense>
  );
}
