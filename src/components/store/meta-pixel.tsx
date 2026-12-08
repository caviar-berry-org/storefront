"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { metaPixelDisabled, tracking } from "@/content/tracking";
import { useConsent } from "./consent/consent-provider";

const pixelId = tracking.meta.pixelId;
const publicPath =
  /^\/(ua|en)(?:\/(?:offer|(?:journal|products)\/[a-z0-9-]+))?$/;

type PixelCommand = unknown[];
type Pixel = ((...command: PixelCommand) => void) & {
  callMethod?: (...command: PixelCommand) => void;
  disablePushState: boolean;
  loaded: boolean;
  push?: Pixel;
  queue: PixelCommand[];
  version: string;
};

let pixelReady: Promise<Pixel | null> | undefined;
let initialized = false;
let lastPage: string | null = null;

function clearPixelCookies() {
  const { hostname, protocol } = location;
  const sharedDomain =
    hostname === "caviar.net.ua" || hostname.endsWith(".caviar.net.ua");
  const attributes = `Max-Age=0; Path=/${protocol === "https:" ? "; Secure" : ""}`;
  try {
    for (const name of ["_fbp", "_fbc"]) {
      document.cookie = `${name}=; ${attributes}`;
      if (sharedDomain)
        document.cookie = `${name}=; ${attributes}; Domain=caviar.net.ua`;
    }
  } catch {
    // Cookie access may be blocked by the browser.
  }
}

function loadPixel(browser: Window & { fbq?: Pixel; _fbq?: Pixel }) {
  if (pixelReady) return pixelReady;

  if (!browser.fbq) {
    const pixel: Pixel = Object.assign(
      (...command: PixelCommand) => {
        if (pixel.callMethod) pixel.callMethod(...command);
        else pixel.queue.push(command);
      },
      { disablePushState: true, loaded: true, queue: [], version: "2.0" },
    );
    pixel.push = pixel;
    browser.fbq = browser._fbq = pixel;
    pixel("consent", "revoke");
  }

  pixelReady = new Promise<Pixel | null>((resolve) => {
    const script = document.createElement("script");
    script.async = true;
    script.src = "https://connect.facebook.net/en_US/fbevents.js";
    script.onload = () => resolve(browser.fbq ?? null);
    script.onerror = () => {
      script.remove();
      pixelReady = undefined;
      resolve(null);
    };
    document.head.append(script);
  });
  return pixelReady;
}

export function MetaPixel() {
  const { decided, marketing } = useConsent();
  const pathname = usePathname();

  useEffect(() => {
    const browser: Window & { fbq?: Pixel } = window;
    if (
      metaPixelDisabled ||
      !marketing ||
      !publicPath.test(pathname) ||
      pathname.endsWith("/products/checkout-test")
    ) {
      if (lastPage !== null) browser.fbq?.("consent", "revoke");
      lastPage = null;
      if (decided && !marketing) clearPixelCookies();
      return;
    }

    let active = true;
    // Wait for the SDK so a delayed response cannot send a stale page view.
    void loadPixel(browser).then((pixel) => {
      if (
        !active ||
        !pixel ||
        browser.location.pathname !== pathname ||
        lastPage === pathname
      )
        return;
      if (lastPage === null) pixel("consent", "grant");
      if (!initialized) {
        pixel("set", "autoConfig", false, pixelId);
        pixel("init", pixelId);
        initialized = true;
      }
      pixel("trackSingle", pixelId, "PageView");
      lastPage = pathname;
    });
    return () => {
      active = false;
    };
  }, [decided, marketing, pathname]);

  return null;
}
