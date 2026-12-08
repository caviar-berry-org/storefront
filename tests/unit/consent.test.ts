import assert from "node:assert/strict";
import test from "node:test";
import {
  consentMaxAge,
  consentedTo,
  parseConsent,
  serializeConsent,
} from "../../src/domain/consent.ts";

const at = Date.UTC(2026, 11, 8);

test("a decision survives the cookie it travels in", () => {
  const value = {
    version: 1,
    analytics: true,
    marketing: false,
    decidedAt: at,
  };
  assert.equal(serializeConsent(value), `v=1&a=1&m=0&t=${at}`);
  assert.deepEqual(parseConsent(serializeConsent(value), 1), value);
  assert.deepEqual(
    parseConsent(
      serializeConsent({ ...value, analytics: false, marketing: true }),
      1,
    ),
    { version: 1, analytics: false, marketing: true, decidedAt: at },
  );
  // Twelve months, per the clause published in the offer.
  assert.equal(consentMaxAge, 365 * 24 * 60 * 60);
});

test("a cookie we did not write is no decision at all", () => {
  for (const hostile of [
    "",
    undefined,
    null,
    "a=1&m=1",
    `v=1&a=1&t=${at}`,
    `v=1&m=1&t=${at}`,
    `v=1&a=yes&m=1&t=${at}`,
    `v=1&a=2&m=1&t=${at}`,
    `v=1&a=true&m=false&t=${at}`,
    "v=1&a=1&m=1&t=0",
    "v=1&a=1&m=1&t=-1",
    "v=1&a=1&m=1&t=later",
    "v=1&a=1&m=1&t=1.5",
    `v=&a=1&m=1&t=${at}`,
    `v=1&a=1&m=1&t=${at}&${"x".repeat(80)}=1`,
  ])
    assert.equal(parseConsent(hostile, 1), null, String(hostile));
});

test("changing the set of services asks again instead of assuming", () => {
  const granted = serializeConsent({
    version: 1,
    analytics: true,
    marketing: true,
    decidedAt: at,
  });
  assert.equal(parseConsent(granted, 1)?.analytics, true);
  assert.equal(parseConsent(granted, 2), null);
  assert.equal(consentedTo(granted, 2, "analytics"), false);
  assert.equal(consentedTo(granted, 2, "marketing"), false);
});

test("the server records a visit marker only for a granted category", () => {
  const analyticsOnly = serializeConsent({
    version: 1,
    analytics: true,
    marketing: false,
    decidedAt: at,
  });
  assert.equal(consentedTo(analyticsOnly, 1, "analytics"), true);
  assert.equal(consentedTo(analyticsOnly, 1, "marketing"), false);
  // No cookie at all, or a refusal: a marker left in the jar earns nothing.
  for (const raw of [
    undefined,
    null,
    "",
    serializeConsent({
      version: 1,
      analytics: false,
      marketing: false,
      decidedAt: at,
    }),
  ])
    assert.equal(consentedTo(raw, 1, "analytics"), false, String(raw));
});
