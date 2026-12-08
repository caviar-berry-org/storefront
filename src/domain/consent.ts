/**
 * The visitor's choice on the two optional categories. Essential technologies
 * are not stored: they are never optional. The value arrives in a cookie the
 * visitor can edit, so anything we did not write counts as no decision.
 */
export const consentCategories = ["analytics", "marketing"] as const;

export type ConsentCategory = (typeof consentCategories)[number];

export type Consent = {
  version: number;
  analytics: boolean;
  marketing: boolean;
  decidedAt: number;
};

export const consentCookie = "ucb-consent";

export const consentMaxAge = 365 * 24 * 60 * 60;

function flag(value: string | null) {
  if (value === "1") return true;
  if (value === "0") return false;
  return null;
}

export function serializeConsent(value: Consent) {
  return [
    `v=${value.version}`,
    `a=${value.analytics ? 1 : 0}`,
    `m=${value.marketing ? 1 : 0}`,
    `t=${value.decidedAt}`,
  ].join("&");
}

/** A decision taken against an older set of services no longer counts. */
export function parseConsent(
  raw: string | undefined | null,
  version: number,
): Consent | null {
  if (!raw || raw.length > 64) return null;
  const query = new URLSearchParams(raw);
  const analytics = flag(query.get("a"));
  const marketing = flag(query.get("m"));
  const decidedAt = Number(query.get("t"));
  if (
    Number(query.get("v")) !== version ||
    analytics === null ||
    marketing === null ||
    !Number.isSafeInteger(decidedAt) ||
    decidedAt <= 0
  )
    return null;
  return { version, analytics, marketing, decidedAt };
}

export function consentedTo(
  raw: string | undefined | null,
  version: number,
  category: ConsentCategory,
) {
  return parseConsent(raw, version)?.[category] === true;
}
