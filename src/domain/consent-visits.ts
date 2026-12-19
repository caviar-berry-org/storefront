import type { Consent } from "./consent.ts";

export const visitChoices = [
  "accepted",
  "partial",
  "declined",
  "undecided",
] as const;
export type VisitChoice = (typeof visitChoices)[number];
export type VisitCounts = Record<VisitChoice, number>;
export const visitTimeout = 30 * 60 * 1000;
export const emptyVisits = (): VisitCounts => ({
  accepted: 0,
  partial: 0,
  declined: 0,
  undecided: 0,
});

export function visitChoice(
  consent: Consent | null,
  purchases: boolean,
): VisitChoice {
  if (!consent) return "undecided";
  if (!consent.analytics && !consent.marketing) return "declined";
  return consent.analytics &&
    consent.marketing &&
    (!purchases || consent.purchaseGrant)
    ? "accepted"
    : "partial";
}

export type VisitUpdate = {
  nonce: string;
  choice: VisitChoice;
  revision: number;
};

export function validVisit(
  input: Record<string, unknown>,
): input is VisitUpdate {
  return (
    Object.keys(input).length === 3 &&
    typeof input.nonce === "string" &&
    /^[a-f0-9]{32}$/.test(input.nonce) &&
    typeof input.revision === "number" &&
    Number.isSafeInteger(input.revision) &&
    input.revision >= 0 &&
    input.revision < 100000 &&
    visitChoices.some((choice) => choice === input.choice)
  );
}

export function visitShares(counts: VisitCounts) {
  const total = visitChoices.reduce((sum, key) => sum + counts[key], 0);
  const rows = visitChoices.map((key) => {
    const exact = total ? (counts[key] * 1000) / total : 0;
    return {
      key,
      count: counts[key],
      tenths: Math.floor(exact),
      fraction: exact % 1,
    };
  });
  const left = total
    ? 1000 - rows.reduce((sum, row) => sum + row.tenths, 0)
    : 0;
  for (const row of [...rows]
    .sort((a, b) => b.fraction - a.fraction)
    .slice(0, left))
    row.tenths++;
  return {
    total,
    rows: rows.map(({ key, count, tenths }) => ({
      key,
      count,
      percent: tenths / 10,
    })),
  };
}

export const visitPeriods = ["week", "month", "year", "all"] as const;
export type VisitPeriod = (typeof visitPeriods)[number];

export function summarizeVisits(
  days: Record<string, VisitCounts>,
  today: string,
) {
  const midnight = Date.parse(today + "T00:00:00Z");
  const sinceMonday = (new Date(midnight).getUTCDay() + 6) % 7;
  const starts = {
    week: new Date(midnight - sinceMonday * 86400000)
      .toISOString()
      .slice(0, 10),
    month: today.slice(0, 7) + "-01",
    year: today.slice(0, 4) + "-01-01",
    all: Object.keys(days).sort()[0] ?? today,
  };
  const totals = {
    week: emptyVisits(),
    month: emptyVisits(),
    year: emptyVisits(),
    all: emptyVisits(),
  };
  for (const [day, counts] of Object.entries(days)) {
    if (day > today) continue;
    for (const period of visitPeriods) {
      if (day < starts[period]) continue;
      for (const key of visitChoices) totals[period][key] += counts[key];
    }
  }
  return { today, starts, totals };
}
