"use client";

import { useLocale } from "@/i18n/client";
import { localizedPath } from "@/i18n/routing";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ComponentProps } from "react";
import { requestSectionScroll } from "./storefront-navigation";

export function StorefrontLink({
  section,
  beforeNavigate,
  ...props
}: Omit<ComponentProps<typeof Link>, "href" | "onNavigate"> & {
  section: string;
  beforeNavigate?: () => void;
}) {
  const router = useRouter();
  const home = localizedPath(useLocale());
  const href = `${home}#${section}`;
  return (
    <Link
      {...props}
      href={href}
      onNavigate={(event) => {
        beforeNavigate?.();
        if (location.pathname !== home) {
          event.preventDefault();
          // The cached home URL can already include a fragment.
          requestSectionScroll(section, home);
          router.push(home, { scroll: false });
        } else {
          event.preventDefault();
          if (location.hash !== `#${section}`)
            history.pushState(
              null,
              "",
              `${location.pathname}${location.search}#${section}`,
            );
          requestSectionScroll(section);
        }
      }}
    />
  );
}
