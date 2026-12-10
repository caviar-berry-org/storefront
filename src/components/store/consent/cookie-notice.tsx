"use client";

import dynamic from "next/dynamic";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { tracking } from "@/content/tracking";
import { CookieLauncher } from "./cookie-launcher";
import { useConsent } from "./consent-provider";

const CookieBanner = dynamic(() => import("./cookie-banner"), {
  ssr: false,
  loading: () => <span id="cookie-banner" data-consent-expanded hidden />,
});
const sessionKey = `ucb-consent-display-v${tracking.consentVersion}`;
let sessionDisplay: string | null = null;
let expandedPath: string | null = null;

function remember(value: string) {
  sessionDisplay = value;
  try {
    sessionStorage.setItem(sessionKey, value);
  } catch {
    // Keep the state for this document when storage is blocked.
  }
}

function previousDisplay() {
  try {
    return sessionStorage.getItem(sessionKey) ?? sessionDisplay;
  } catch {
    return sessionDisplay;
  }
}

type NoticeProps = {
  trigger: HTMLElement | null;
  preferences: boolean;
  close: () => void;
};

export function CookieNotice(props: NoticeProps) {
  const path = usePathname();
  const search = useSearchParams();
  if (search.has("static")) return null;
  return <Notice key={path} path={path} {...props} />;
}

function Notice({
  path,
  trigger,
  preferences,
  close,
}: NoticeProps & { path: string }) {
  const { decided } = useConsent();
  const [display, setDisplay] = useState<"waiting" | "expanded" | "collapsed">(
    "waiting",
  );
  const expanded = !!trigger || (!decided && display === "expanded");

  const returnFocus = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (expanded) {
      returnFocus.current = trigger;
    } else if (returnFocus.current) {
      returnFocus.current.focus({ preventScroll: true });
      returnFocus.current = null;
    }
  }, [expanded, trigger]);

  useEffect(() => {
    if (decided || trigger || display !== "waiting") return;
    const previous = previousDisplay();
    const navigation = performance.getEntriesByType("navigation")[0] as
      PerformanceNavigationTiming | undefined;
    const navigated =
      previous === "expanded" &&
      (expandedPath ? expandedPath !== path : navigation?.type !== "reload");
    const folded = previous === "collapsed" || navigated;
    let timer: number;
    function show() {
      if (folded) {
        remember("collapsed");
        setDisplay("collapsed");
        return;
      }
      const splash = document.querySelector<HTMLElement>("#session-splash");
      if (
        document.hidden ||
        splash?.offsetHeight ||
        getComputedStyle(document.documentElement)
          .getPropertyValue("--hero-intro-state")
          .trim() ||
        document.querySelector("dialog[open]") ||
        document.activeElement?.matches(
          "input, textarea, select, [contenteditable=true]",
        )
      ) {
        timer = window.setTimeout(show, 250);
        return;
      }
      expandedPath = path;
      remember("expanded");
      setDisplay("expanded");
    }
    function schedule() {
      timer = window.setTimeout(
        show,
        folded ? 0 : /^\/(ua|en)$/.test(path) ? 2500 : 1000,
      );
    }
    if (document.readyState === "complete") schedule();
    else window.addEventListener("load", schedule, { once: true });
    return () => {
      clearTimeout(timer);
      window.removeEventListener("load", schedule);
    };
  }, [decided, display, path, trigger]);

  function collapse() {
    if (!trigger && document.activeElement?.closest(".cookie-banner")) {
      returnFocus.current = document.querySelector(".cookie-launcher");
    }
    if (!decided) remember("collapsed");
    setDisplay("collapsed");
    close();
  }

  return (
    <>
      <CookieLauncher
        collapsed={!decided && display === "collapsed"}
        decided={decided}
        expanded={expanded}
        path={path}
      />
      {expanded ? (
        <CookieBanner
          manual={!!trigger}
          preferences={preferences}
          collapse={collapse}
        />
      ) : (
        <span id="cookie-banner" hidden />
      )}
    </>
  );
}
