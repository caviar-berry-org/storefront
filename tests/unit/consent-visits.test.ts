import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import {
  emptyVisits,
  summarizeVisits,
  validVisit,
  visitChoice,
  visitShares,
  type VisitUpdate,
} from "../../src/domain/consent-visits.ts";
import { memoryFirestore } from "../helpers/firestore.ts";
import { serverModule } from "../helpers/server-module.ts";

const input: VisitUpdate = {
  nonce: "b".repeat(32),
  revision: 0,
  choice: "undecided",
};
const origin = "https://caviar.net.ua";
const day = Date.parse("2026-12-19T21:55:00Z");
function service(db: unknown) {
  return serverModule<typeof import("../../src/lib/server/consent-visits.ts")>(
    "src/lib/server/consent-visits.ts",
    {
      "./firestore": { firebaseAdminDatabase: () => db },
      "next/cache": { unstable_cache: (fn: unknown) => fn },
    },
  );
}

test("consent categories distinguish no decision from refusal and account for purchase availability", () => {
  const value = {
    analytics: true,
    marketing: true,
    version: 4,
    decidedAt: day,
  };
  assert.equal(visitChoice(null, true), "undecided");
  assert.equal(visitChoice(value, false), "accepted");
  assert.equal(visitChoice(value, true), "partial");
  assert.equal(
    visitChoice({ ...value, purchaseGrant: "a".repeat(32) }, true),
    "accepted",
  );
  assert.equal(visitChoice({ ...value, analytics: false }, true), "partial");
  assert.equal(
    visitChoice({ ...value, marketing: false, analytics: false }, true),
    "declined",
  );
  assert.equal(visitShares(emptyVisits()).total, 0);
  const { rows } = visitShares({
    ...emptyVisits(),
    accepted: 1,
    partial: 1,
    declined: 1,
  });
  assert.equal(
    rows.reduce((sum, r) => sum + Math.round(r.percent * 10), 0),
    1000,
  );
  assert.equal(rows.at(-1)?.percent, 0);
});

test("a visit changes one daily total even across midnight, retries and reordered updates", async () => {
  const store = memoryFirestore();
  const { recordConsentVisit: save } = service(store.db);
  await Promise.all([save(input, day), save(input, day)]);
  const key = "consentVisitTotals/2026";
  const totals = () =>
    store.rows.get(key)?.["2026-12-19"] as Record<string, number>;
  assert.deepEqual(totals(), { ...emptyVisits(), undecided: 1 });
  await save({ ...input, choice: "accepted", revision: 1 }, day + 600000);
  await save({ ...input, choice: "partial", revision: 3 }, day + 610000);
  await save({ ...input, choice: "declined", revision: 2 }, day + 620000);
  await save({ ...input, nonce: "a".repeat(32), choice: "declined" }, day);
  assert.deepEqual(totals(), {
    ...emptyVisits(),
    partial: 1,
    declined: 1,
  });
  assert.equal(Object.hasOwn(store.rows.get(key)!, "2026-12-20"), false);
  assert.ok(!JSON.stringify([...store.rows]).includes(input.nonce));
  store.unavailable();
  await assert.rejects(
    save({ ...input, revision: 4, choice: "accepted" }, day),
  );
  assert.equal(totals().partial, 1);
});

test("the counter enforces origin, shape, request budget and failure isolation", async () => {
  let writes = 0;
  let fail = false;
  const site = { production: true, url: new URL(origin) };
  const { POST } = serverModule<
    typeof import("../../src/app/api/consent-visits/route.ts")
  >("src/app/api/consent-visits/route.ts", {
    "@/lib/metadata": { site },
    "@/lib/server/consent-visits": {
      recordConsentVisit: async () => {
        if (fail) throw Error();
        writes++;
      },
    },
  });
  async function post(body: unknown, source = origin) {
    return (
      await POST(
        new Request(origin + "/api/consent-visits", {
          method: "POST",
          headers: { origin: source, "content-type": "application/json" },
          body: JSON.stringify(body),
        }),
      )
    ).status;
  }
  assert.equal(await post(input, "https://other.test"), 403);
  site.production = false;
  assert.equal(await post(input), 403);
  site.production = true;
  for (const bad of [
    { ...input, choice: "whatever" },
    { ...input, revision: -1 },
    { ...input, nonce: "bad" },
    { ...input, url: "private" },
  ]) {
    assert.ok(!validVisit(bad));
    assert.equal(await post(bad), 400);
  }
  assert.equal(writes, 0);
  assert.equal(await post(input), 204);
  fail = true;
  assert.equal(await post(input), 503);
  for (let i = 6; i < 60; i++) await post(input);
  assert.equal(await post(input), 429);
  assert.equal(writes, 1);
});

test("only staff can request consent summaries and errors are not empty data", async () => {
  let staff = false,
    reads = 0;
  const { queryConsentReport } = serverModule<
    typeof import("../../src/app/(staff)/admin/seo/actions.ts")
  >("src/app/(staff)/admin/seo/actions.ts", {
    "@/lib/server/staff-session": {
      getStaffSession: async () => (staff ? { role: "manager" } : null),
    },
    "@/lib/server/dashboard-metrics": {},
    "@/lib/server/consent-visits": {
      readConsentVisits: async () => {
        if (++reads === 2) throw Error();
        return summarizeVisits({}, "2026-12-19");
      },
    },
  });
  assert.equal((await queryConsentReport()).error, "session");
  staff = true;

  assert.equal(reads, 0);
  assert.deepEqual(
    (await queryConsentReport()).data?.totals.week,
    emptyVisits(),
  );
  assert.equal((await queryConsentReport()).error, "unavailable");
});

test(
  "Firestore serializes parallel counters and queries the requested days",
  { skip: !process.env.FIRESTORE_EMULATOR_HOST },
  async (t) => {
    const host = process.env.FIRESTORE_EMULATOR_HOST!;
    assert.match(host, /^127\.0\.0\.1:\d+$/);
    const { Firestore } = await import("@google-cloud/firestore");
    const db = new Firestore({
      projectId: "demo-consent-" + randomUUID().slice(0, 8),
      host,
      ssl: false,
    });
    t.after(() => db.terminate());
    const { recordConsentVisit: save, readConsentVisits: read } = service(db);
    await Promise.all([
      save(input, day),
      save({ ...input, choice: "accepted", revision: 1 }, day),
      save({ ...input, nonce: "c".repeat(32) }, day),
    ]);
    assert.deepEqual((await read("2026-12-19")).totals.all, {
      ...emptyVisits(),
      accepted: 1,
      undecided: 1,
    });
    assert.deepEqual((await read("2027-01-01")).totals.year, emptyVisits());
  },
);

test("calendar windows include Monday across New Year and distinguish the start of collection", () => {
  const days = Object.fromEntries(
    ["2025-12-01", "2026-12-27", "2026-12-28", "2027-01-01", "2027-01-04"].map(
      (day) => [day, { ...emptyVisits(), accepted: 1 }],
    ),
  );
  const { starts, totals } = summarizeVisits(days, "2027-01-03");
  assert.deepEqual(starts, {
    week: "2026-12-28",
    month: "2027-01-01",
    year: "2027-01-01",
    all: "2025-12-01",
  });
  assert.deepEqual(
    [
      totals.week.accepted,
      totals.month.accepted,
      totals.year.accepted,
      totals.all.accepted,
    ],
    [2, 1, 1, 4],
  );
  assert.equal(summarizeVisits(days, "2027-01-04").totals.week.accepted, 1);
});
