import "server-only";
import { createHash } from "node:crypto";
import { unstable_cache } from "next/cache";
import { kyivDay, kyivDayStart } from "@/domain/analytics-window";
import {
  emptyVisits,
  summarizeVisits,
  type VisitCounts,
  visitChoices,
  type VisitUpdate,
} from "@/domain/consent-visits";
import { firebaseAdminDatabase } from "./firestore";

const collection = "consentVisitTotals";
type Receipt = { proof: string; revision: number; day: string };

export async function recordConsentVisit(
  update: VisitUpdate,
  now = Date.now(),
) {
  const db = firebaseAdminDatabase();
  const today = kyivDay(now);
  const yesterday = kyivDay(kyivDayStart(today) - 1);
  const proofs = visitChoices.map((choice) =>
    createHash("sha256")
      .update(update.nonce + choice)
      .digest("base64url"),
  );
  // A bounded replay window holds only opaque proofs, separate from daily counts.
  const ledger = db
    .collection("consentVisitProofs")
    .doc(update.nonce.slice(0, 1));
  await db.runTransaction(async (tx) => {
    const stored = (await tx.get(ledger)).get("recent") as
      Receipt[] | undefined;
    const recent = (stored ?? []).filter(
      (entry) => entry.day === today || entry.day === yesterday,
    );
    const prior = recent.find((entry) => proofs.includes(entry.proof));
    if (prior && prior.revision >= update.revision) return;
    const day = prior?.day ?? today;
    const ref = db.collection(collection).doc(day.slice(0, 4));
    const doc = await tx.get(ref);
    const counts: VisitCounts = { ...emptyVisits(), ...doc.get(day) };
    if (prior) {
      const previous = visitChoices[proofs.indexOf(prior.proof)]!;
      if (counts[previous] <= 0) throw new Error("Inconsistent visit total");
      counts[previous]--;
    }
    counts[update.choice]++;
    tx.set(ref, { [day]: counts }, { merge: true });
    const proof = proofs[visitChoices.indexOf(update.choice)]!;
    tx.set(ledger, {
      recent: [
        ...recent.filter((entry) => entry !== prior).slice(-1023),
        { day, proof, revision: update.revision },
      ],
    });
  });
}

export const readConsentVisits = unstable_cache(
  async (today: string) => {
    const result = await firebaseAdminDatabase().collection(collection).get();
    const days: Record<string, VisitCounts> = {};
    for (const doc of result.docs) Object.assign(days, doc.data());
    return summarizeVisits(days, today);
  },
  ["consent-visits-calendar-v1"],
  { revalidate: 300 },
);
