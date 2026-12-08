import type { BrowserContextOptions } from "@playwright/test";
import { tracking } from "../../src/content/tracking";
import { consentCookie, serializeConsent } from "../../src/domain/consent";

export function decidedStorage(
  baseURL: string,
): BrowserContextOptions["storageState"] {
  const url = new URL(baseURL);
  return {
    cookies: [
      {
        name: consentCookie,
        value: encodeURIComponent(
          serializeConsent({
            version: tracking.consentVersion,
            analytics: false,
            marketing: false,
            decidedAt: Date.now(),
          }),
        ),
        domain: url.hostname,
        path: "/",
        httpOnly: false,
        secure: url.protocol === "https:",
        sameSite: "Lax",
        expires: -1,
      },
    ],
    origins: [],
  };
}
