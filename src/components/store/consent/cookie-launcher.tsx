"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslator } from "@/i18n/client";
import { useConsent } from "./consent-provider";

export function CookieLauncher({
  collapsed,
  decided,
  expanded,
  path,
}: {
  collapsed: boolean;
  decided: boolean;
  expanded: boolean;
  path: string;
}) {
  const t = useTranslator();
  const { open } = useConsent();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [end, setEnd] = useState({ visible: false, dark: false });

  useEffect(() => {
    const main = document.querySelector("main");
    const button = buttonRef.current;
    if (!main || !button) return;
    const footer = document.querySelector(".fb");
    const contacts = footer?.querySelector(".fb-about");
    const sentinel = footer ? null : document.createElement("span");
    if (sentinel) {
      sentinel.className = "cookie-end";
      sentinel.setAttribute("aria-hidden", "true");
      main.append(sentinel);
    }
    let frame = 0;
    function schedulePosition() {
      if (frame || !contacts || !button) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        button.style.setProperty(
          "--cookie-contact-top",
          `${contacts.getBoundingClientRect().top}px`,
        );
      });
    }
    const resize =
      footer && contacts ? new ResizeObserver(schedulePosition) : null;
    function stopPositioning() {
      window.removeEventListener("scroll", schedulePosition);
      resize?.disconnect();
      cancelAnimationFrame(frame);
      frame = 0;
      button?.style.removeProperty("--cookie-contact-top");
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry) return;
      setEnd({
        visible: entry.isIntersecting,
        dark:
          entry.isIntersecting &&
          entry.target.getAttribute("data-tone") === "dark",
      });
      if (entry.isIntersecting && footer && contacts) {
        window.addEventListener("scroll", schedulePosition, { passive: true });
        resize?.observe(footer);
        resize?.observe(contacts);
        schedulePosition();
      } else {
        stopPositioning();
      }
    });
    observer.observe(footer ?? sentinel!);
    return () => {
      observer.disconnect();
      stopPositioning();
      sentinel?.remove();
    };
  }, [path]);

  return (
    <button
      ref={buttonRef}
      type="button"
      className="cookie-launcher"
      data-visible={!expanded && (collapsed || (decided && end.visible))}
      data-tone={end.dark ? "dark" : undefined}
      aria-expanded={expanded}
      aria-controls="cookie-banner"
      aria-label={t("consent.settings")}
      onClick={(event) => open(event.currentTarget, "notice")}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        width="24"
        height="24"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
        fill="none"
      >
        <path d="M20.8 12.8A9 9 0 1 1 10.7 3.1a4 4 0 0 0 4.8 5.3 4.2 4.2 0 0 0 5.3 4.4Z" />
        <g fill="currentColor" stroke="none">
          <circle cx="8.3" cy="10.7" r="1" />
          <circle cx="12.8" cy="15.5" r="1" />
          <circle cx="7.8" cy="15.2" r=".7" />
        </g>
      </svg>
    </button>
  );
}
