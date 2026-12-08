"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { tracking } from "@/content/tracking";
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
  const { marketing } = useConsent();
  const pathname = usePathname();
  const lastPage = useRef<string | null>(null);

  useEffect(() => {
    const browser: Window & { fbq?: Pixel } = window;
    if (
      !marketing ||
      !publicPath.test(pathname) ||
      pathname.endsWith("/products/checkout-test")
    ) {
      if (lastPage.current !== null) browser.fbq?.("consent", "revoke");
      lastPage.current = null;
      return;
    }

    let active = true;
    // Wait for the SDK so a delayed response cannot send a stale page view.
    void loadPixel(browser).then((pixel) => {
      if (
        !active ||
        !pixel ||
        browser.location.pathname !== pathname ||
        lastPage.current === pathname
      )
        return;
      if (lastPage.current === null) pixel("consent", "grant");
      if (!initialized) {
        pixel("set", "autoConfig", false, pixelId);
        pixel("init", pixelId);
        initialized = true;
      }
      pixel("trackSingle", pixelId, "PageView");
      lastPage.current = pathname;
    });
    return () => {
      active = false;
    };
  }, [marketing, pathname]);

  return null;
}
