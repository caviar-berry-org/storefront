"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useLayoutEffect, useSyncExternalStore } from "react";
import { tracking } from "@/content/tracking";
import { consentMaxAge } from "@/domain/consent";
import {
  ecommerceValue,
  purchaseIdentifiers,
  type EcommerceEvent,
  type EcommerceItem,
} from "@/domain/ecommerce";
import {
  getCurrentConsent,
  subscribeToConsent,
  useConsent,
} from "./consent/consent-provider";

const { measurementId, origin } = tracking.google;
const purchaseIdentifierTimeoutMs = 2000;
const disabled = `ga-disable-${measurementId}` as const;
const campaignKeys = ["utm_source", "utm_medium", "utm_campaign"] as const;
const campaignValue = /^[a-z0-9][a-z0-9._-]{0,63}$/i;
const campaignStorage = "ucb-ga4-campaign";
const denied = {
  analytics_storage: "denied",
  ad_storage: "denied",
  ad_user_data: "denied",
  ad_personalization: "denied",
} as const;

type Tag = (...command: unknown[]) => void;
type GoogleWindow = Window & {
  [disabled]?: boolean;
  dataLayer?: unknown[];
  gtag?: Tag;
};

let loading: Promise<Tag | null> | undefined;
let transportGuarded = false;
let awaitingFreshView = false;
let configured = false;
let analyticsGranted = false;
let lastView = "";
let previousPage = "";
let pendingCampaign = "";
let page:
  | {
      pathname: string;
      ready: Promise<Tag | null>;
    }
  | undefined;
const pageListeners = new Set<() => void>();

function subscribeToPage(listener: () => void) {
  pageListeners.add(listener);
  return () => {
    pageListeners.delete(listener);
  };
}

function publishPage(next: typeof page) {
  page = next;
  pageListeners.forEach((listener) => listener());
}

export function useEcommercePage() {
  return useSyncExternalStore(
    subscribeToPage,
    () => page,
    () => undefined,
  );
}

export async function readPurchaseIdentifiers(
  grant: string,
  signal: AbortSignal,
) {
  const activePage = page;
  if (!activePage || !isCurrentPage(activePage.pathname)) return null;
  const current = () =>
    !signal.aborted &&
    page === activePage &&
    isCurrentPage(activePage.pathname) &&
    getCurrentConsent()?.purchaseGrant === grant;
  if (!current()) return null;

  return new Promise<ReturnType<typeof purchaseIdentifiers>>((resolve) => {
    let client: unknown;
    let session: unknown;
    let replies = 0;
    let finished = false;
    const finish = (result: ReturnType<typeof purchaseIdentifiers>) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      resolve(result);
    };
    const abort = () => finish(null);
    const result = () =>
      current() ? purchaseIdentifiers(client, session) : null;
    const timer = setTimeout(
      () => finish(result()),
      purchaseIdentifierTimeoutMs,
    );
    signal.addEventListener("abort", abort, { once: true });
    void activePage.ready
      .then((tag) => {
        if (finished || !tag || !current()) return finish(null);
        tag("get", measurementId, "client_id", (value: unknown) => {
          client = value;
          if (++replies === 2) finish(result());
        });
        tag("get", measurementId, "session_id", (value: unknown) => {
          session = value;
          if (++replies === 2) finish(result());
        });
      })
      .catch(abort);
  });
}

export function ecommerceReporter() {
  const activePage = page;
  const consent = getCurrentConsent();
  if (!activePage || !consent?.analytics || !isCurrentPage(activePage.pathname))
    return undefined;

  return (
    event: EcommerceEvent,
    items: EcommerceItem[],
    stillVisible?: () => boolean,
  ) => {
    if (!items.length) return;
    const deadline = performance.now() + 10_000;
    void activePage.ready.then((tag) => {
      const currentConsent = getCurrentConsent();
      if (
        !tag ||
        activePage !== page ||
        !currentConsent?.analytics ||
        currentConsent.decidedAt !== consent.decidedAt ||
        performance.now() > deadline ||
        !isCurrentPage(activePage.pathname) ||
        (stillVisible && !stillVisible())
      )
        return;
      tag("event", event, {
        send_to: measurementId,
        page_location: origin + activePage.pathname,
        currency: "UAH",
        value: ecommerceValue(items),
        items,
      });
    });
  };
}

function isCurrentPage(pathname: string) {
  return (
    location.origin === origin &&
    location.pathname === pathname &&
    !new URLSearchParams(location.search).has("static")
  );
}

function blockCollection(input: RequestInfo | URL) {
  const target = input instanceof Request ? input.url : input;
  if (typeof target === "string" && !target.includes("/g/collect"))
    return false;
  const url = URL.parse(target, location.href);
  if (
    url?.pathname !== "/g/collect" ||
    !/(^|\.)google-analytics\.com$/.test(url.hostname) ||
    url.searchParams.get("tid") !== measurementId
  )
    return false;
  if (!getCurrentConsent()?.analytics) {
    awaitingFreshView = true;
    return true;
  }
  // On rapid opt-in the SDK flushes the previous batch before the new page view.
  if (url.searchParams.get("en") === "page_view") awaitingFreshView = false;
  return awaitingFreshView;
}

// The SDK can flush an already queued hit after ga-disable and cookie deletion.
function guardCollection() {
  if (transportGuarded) return;
  const fetch = window.fetch.bind(window);
  window.fetch = (...args) =>
    blockCollection(args[0])
      ? Promise.resolve(new Response(null, { status: 204 }))
      : fetch(...args);
  if (navigator.sendBeacon) {
    const beacon = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = (...args) =>
      blockCollection(args[0]) || beacon(...args);
  }
  transportGuarded = true;
}

function loadTag(browser: GoogleWindow) {
  if (loading) return loading;
  guardCollection();

  const queue = (browser.dataLayer ??= []);
  const tag = (browser.gtag ??= function () {
    // eslint-disable-next-line prefer-rest-params -- Google tag uses Arguments entries in its queue.
    queue.push(arguments);
  });
  browser[disabled] = true;
  tag("consent", "default", denied);

  loading = new Promise<Tag | null>((resolve) => {
    const script = document.createElement("script");
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${measurementId}`;
    script.referrerPolicy = "no-referrer";
    script.onload = () => resolve(tag);
    script.onerror = () => {
      script.remove();
      loading = undefined;
      resolve(null);
    };
    document.head.append(script);
  });
  return loading;
}

function clearCookies() {
  try {
    for (const entry of document.cookie.split(";")) {
      const name = entry.trim().split("=")[0] ?? "";
      if (!/^_ga(?:_[A-Za-z0-9]+)?$/.test(name)) continue;
      const expired = `${name}=; Max-Age=0; Path=/; Secure; SameSite=Lax`;
      document.cookie = expired;
      document.cookie = `${expired}; Domain=${location.hostname}`;
    }
  } catch {
    // Cookie storage may be blocked.
  }
}

function revoke(browser: GoogleWindow) {
  browser[disabled] = true;
  lastView = "";
  previousPage = "";
  if (analyticsGranted) {
    awaitingFreshView = true;
    analyticsGranted = false;
    browser.gtag?.("consent", "update", denied);
  }
  clearCookies();
}

function referrer(paths: readonly string[]) {
  const url = URL.parse(document.referrer);
  if (!url || !["https:", "http:"].includes(url.protocol)) return "";
  if (url.origin !== origin) return url.origin;
  return paths.includes(url.pathname) ? origin + url.pathname : "";
}

function landingCampaign(search: string) {
  const query = new URLSearchParams(search);
  const campaign = new URLSearchParams();
  for (const key of campaignKeys) {
    const value = query.get(key);
    if (value && campaignValue.test(value) && /[a-z]/i.test(value))
      campaign.set(key, value);
  }
  return campaign.has("utm_source") ? campaign.toString() : "";
}

function rememberCampaign(search: string) {
  if (pendingCampaign) return;
  const current = landingCampaign(search);
  try {
    const saved = landingCampaign(
      sessionStorage.getItem(campaignStorage) ?? "",
    );
    pendingCampaign = saved || current;
    if (!saved && current) sessionStorage.setItem(campaignStorage, current);
  } catch {
    pendingCampaign = current;
  }
}

function clearCampaign() {
  pendingCampaign = "";
  try {
    sessionStorage.removeItem(campaignStorage);
  } catch {}
}

function recordPage(
  browser: GoogleWindow,
  tag: Tag,
  pathname: string,
  paths: readonly string[],
) {
  browser[disabled] = false;
  if (lastView === pathname) return;

  const page = {
    page_location: origin + pathname,
    page_referrer: previousPage || referrer(paths),
    page_title: document.title,
  };
  // Keep vendor-generated events on the same public URL as the manual view.
  tag("set", page);
  if (!analyticsGranted) {
    tag("consent", "update", { analytics_storage: "granted" });
    analyticsGranted = true;
  }
  if (!configured) {
    // The Google tag can send its first view before processing config.
    tag("set", { send_page_view: false });
    tag("js", new Date());
    tag("config", measurementId, {
      send_page_view: false,
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
      cookie_expires: consentMaxAge,
      cookie_update: false,
    });
    configured = true;
  }
  tag("event", "page_view", {
    ...page,
    ...(pendingCampaign && {
      page_location: `${page.page_location}?${pendingCampaign}`,
    }),
    send_to: measurementId,
  });
  if (pendingCampaign) clearCampaign();
  lastView = pathname;
  previousPage = page.page_location;
}

export function GoogleAnalytics({ paths }: { paths: readonly string[] }) {
  const pathname = usePathname();
  const staticPage = useSearchParams().has("static");
  const { analytics } = useConsent();

  useLayoutEffect(() => {
    if (location.origin !== origin) return;
    return subscribeToConsent(() => {
      const consent = getCurrentConsent();
      if (!consent?.analytics) {
        if (consent || page) clearCampaign();
        revoke(window);
      }
    });
  }, []);

  useLayoutEffect(() => {
    const browser: GoogleWindow = window;
    if (location.origin !== origin) return;
    const consent = getCurrentConsent();
    const publicPage = !staticPage && paths.includes(pathname);
    if (publicPage && (!consent || consent.analytics))
      rememberCampaign(location.search);
    if (!analytics || !consent?.analytics) {
      if (consent && !consent.analytics) clearCampaign();
      revoke(browser);
      return;
    }
    if (!publicPage) {
      browser[disabled] = true;
      lastView = "";
      return;
    }

    let active = true;
    const activePage = {
      pathname,
      ready: loadTag(browser).then((tag) => {
        if (
          active &&
          tag &&
          getCurrentConsent()?.analytics &&
          isCurrentPage(pathname)
        ) {
          recordPage(browser, tag, pathname, paths);
          return tag;
        }
        return null;
      }),
    };
    publishPage(activePage);
    return () => {
      active = false;
      if (page === activePage) publishPage(undefined);
      browser[disabled] = true;
    };
  }, [analytics, pathname, paths, staticPage]);

  return null;
}
