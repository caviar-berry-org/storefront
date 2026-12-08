import type { Page } from "@playwright/test";

/** A benchmark-range address, so one test's budget is its own. */
function address() {
  const octet = () => Math.floor(Math.random() * 256);
  return `198.18.${octet()}.${octet()}`;
}

/**
 * The per-client request budget attributes every local request to one bucket,
 * so without this the suite spends a shared budget and later specs see 429.
 */
export async function isolateRequestBudget(page: Page) {
  await page.setExtraHTTPHeaders({ "x-forwarded-for": address() });
}

/** The same, for `request` fixtures that pass headers themselves. */
export const requestBudgetHeaders = () => ({ "x-forwarded-for": address() });
