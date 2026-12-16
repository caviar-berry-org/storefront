import "server-only";
import { kyivDate } from "@/domain/inquiry";
import {
  promoCampaignOpen,
  readManagedPromoCampaign,
  usesLocalPromoSets,
} from "../catalog/promo-campaign";
import { promoEnabled } from "../catalog/promo-enabled";
import type { PromoCampaign } from "@/domain/promo-campaign";
import { catalogCollections } from "@/lib/catalog-collections";
import {
  validCatalogId,
  productView,
  type CaviarData,
} from "@/domain/managed-catalog";
import { isVariantAvailable, type Product } from "@/domain/catalog";
import type { PromoSetView } from "@/domain/promo-sets";
import { orderCollection } from "../orders/storage";
import { createHash } from "node:crypto";
import { firebaseAdminDatabase } from "../firestore";
import {
  mailbox,
  MailError,
  sendMail,
  smtpTransport,
  type MailTransport,
} from "./smtp";
import { logCommerce } from "../observability";
import { ownerMessage, restockMessage } from "./templates";
import type { Locale } from "@/i18n/routing";
async function restockedSets(products?: readonly Product[]) {
  const { freshPromoSets } = await import("../catalog/promo-sets");
  return freshPromoSets(products);
}
function noticeInCampaign(campaign: PromoCampaign | null, createdAt: unknown) {
  return (
    promoCampaignOpen(campaign) &&
    typeof createdAt === "number" &&
    Number.isFinite(createdAt) &&
    kyivDate(new Date(createdAt)) >= campaign!.startsOn
  );
}

export function ownerRecipients() {
  const values = (process.env.OWNER_NOTIFICATION_EMAILS ?? "")
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);

  return [
    ...new Set(
      values.map((v) => mailbox(v)).filter((v): v is string => Boolean(v)),
    ),
  ];
}
export function queueOwnerMail(
  tx: FirebaseFirestore.Transaction,
  db: FirebaseFirestore.Firestore,
  sourceId: string,
  type: "gift" | "corporate" | "write" | "order",
  fields: Record<string, string>,
  url: string,
  paid = false,
) {
  for (const to of ownerRecipients()) {
    const id = `owner-${sourceId}-${createHash("sha256").update(to).digest("hex")}`;
    tx.create(db.collection("mailJobs").doc(id), {
      purpose: "owner",
      paid,
      to,
      type,
      fields,
      url,
      state: "pending",
      nextAttemptAt: Date.now(),
      attempts: 0,
      createdAt: Date.now(),
    });
  }
}
export async function deliverMailJobs() {
  const db = firebaseAdminDatabase();
  const purposes = [
    ...(process.env.OWNER_EMAIL_ENABLED === "true" ? ["owner"] : []),
    ...(process.env.RESTOCK_EMAIL_ENABLED === "true" ? ["restock"] : []),
  ];
  if (!purposes.length) return;
  const started = Date.now();
  // Opened lazily, and optional: if a pooled transport cannot be created the run
  // falls back to one connection per letter, so a configuration fault still
  // surfaces from sendMail and is classified exactly as it was before.
  let shared: MailTransport | undefined;
  let unpoolable = false;
  const pooled = () => {
    if (!shared && !unpoolable)
      try {
        shared = smtpTransport(process.env, true);
      } catch {
        unpoolable = true;
      }
    return shared;
  };
  try {
    await drainMailJobs(db, purposes, started, pooled);
  } finally {
    shared?.close();
  }
}

async function deferNotice(
  tx: FirebaseFirestore.Transaction,
  db: FirebaseFirestore.Firestore,
  ref: FirebaseFirestore.DocumentReference,
  inquiryId: string,
) {
  const inquiry = db.collection("inquiries").doc(inquiryId);
  if ((await tx.get(inquiry)).get("status") === "processed") {
    tx.delete(ref);
    tx.update(inquiry, { status: "new", mailState: null });
  } else {
    tx.update(ref, { state: "suppressed" });
  }
}

async function drainMailJobs(
  db: FirebaseFirestore.Firestore,
  purposes: string[],
  started: number,
  pooled: () => MailTransport | undefined,
) {
  while (Date.now() - started < 45000) {
    const jobs = await db
      .collection("mailJobs")
      .where("purpose", "in", purposes)
      .where("state", "in", ["pending", "failed"])
      .where("nextAttemptAt", "<=", Date.now())
      .orderBy("nextAttemptAt")
      .limit(20)
      .get();
    if (!jobs.size) break;
    let claimed = 0;
    const sets = jobs.docs.some((doc) => doc.get("promoId"))
      ? await restockedSets().catch(() => null)
      : undefined;
    async function deliver(snapshot: FirebaseFirestore.QueryDocumentSnapshot) {
      const ref = snapshot.ref;
      // Firestore retries a transaction callback on contention, so it must stay
      // free of side effects: the outcome is reported back and counted outside.
      const result = await db.runTransaction(
        async (
          tx,
        ): Promise<
          | {
              job: FirebaseFirestore.DocumentData;
              promoCampaign: Awaited<
                ReturnType<typeof readManagedPromoCampaign>
              >;
            }
          | { suppressed: true }
          | null
        > => {
          const d = (await tx.get(ref)).data();
          if (
            !d ||
            !["pending", "failed"].includes(d.state) ||
            d.nextAttemptAt > Date.now() ||
            d.attempts >= 3
          )
            return null;
          if (d.purpose === "owner" && d.type === "order") {
            const order = (
              await tx.get(orderCollection(db).doc(d.fields.id))
            ).data();
            if (
              !order ||
              (order.payment.method === "online" &&
                (!d.paid || order.payment.status !== "paid"))
            ) {
              tx.update(ref, { state: "suppressed" });
              return { suppressed: true };
            }
          }
          if (d.purpose === "restock" && (d.giftId || d.productId)) {
            const kind = d.giftId ? "gift-sets" : "caviar";
            const item = await tx.get(
              db
                .collection(catalogCollections[kind].published)
                .doc(d.giftId || d.productId),
            );
            const data = item.get("data");
            if (
              !data ||
              data.manualOutOfStock ||
              (!d.giftId &&
                !productView(
                  data as CaviarData,
                  "ua",
                  kyivDate(),
                  true,
                ).variants.some(
                  (v) =>
                    (!d.variantId || v.id === d.variantId) &&
                    isVariantAvailable(v),
                ))
            ) {
              await deferNotice(tx, db, ref, d.inquiryId);
              return { suppressed: true };
            }
          }
          let promoCampaign = null;
          if (d.purpose === "restock" && d.promoId) {
            if (sets === null) return null;
            const { transactionalPromoOffer } =
              await import("../catalog/promo-sets");
            promoCampaign = await transactionalPromoOffer(
              tx,
              db,
              d.promoId,
              d.promoVersion,
            );
            const offer = sets?.find(
              (s) => s.id === d.promoId && s.version === d.promoVersion,
            );
            const active = noticeInCampaign(promoCampaign, d.createdAt);
            if (active && offer && !offer.stockQuantity) {
              await deferNotice(tx, db, ref, d.inquiryId);
              return { suppressed: true };
            }
            if (!active || !offer) {
              tx.update(ref, { state: "suppressed" });
              tx.update(db.collection("inquiries").doc(d.inquiryId), {
                mailState: "suppressed",
                status: "cancelled",
              });
              return { suppressed: true };
            }
          }
          tx.update(ref, {
            state: "sending",
            attempts: d.attempts + 1,
            lastAttemptAt: Date.now(),
          });
          if (d.inquiryId)
            tx.update(db.collection("inquiries").doc(d.inquiryId), {
              mailState: "sending",
            });
          return { job: d, promoCampaign };
        },
      );
      if (!result) return;
      claimed++;
      if ("suppressed" in result) {
        logCommerce("warn", "mail.suppressed", { job: ref.id });
        return;
      }
      const job = result.job;
      if (job.promoId && !promoCampaignOpen(result.promoCampaign)) {
        const cancel = db.batch();
        cancel.update(ref, { state: "suppressed" });
        cancel.update(db.collection("inquiries").doc(job.inquiryId), {
          mailState: "suppressed",
          status: "cancelled",
        });
        await cancel.commit();
        return;
      }
      let state = "accepted";
      try {
        const message =
          job.purpose === "owner"
            ? ownerMessage(job.type, job.fields, job.url)
            : restockMessage(
                job.locale,
                job.name,
                job.url,
                job.giftId ? "gift" : Boolean(job.promoId),
              );
        const transport = pooled();
        await sendMail(job.to, message, ref.id, {
          purpose: job.purpose,
          ...(transport && { transport }),
        });
      } catch (error) {
        state =
          error instanceof MailError && !error.uncertain ? "failed" : "unknown";
      }
      // A failed persistence write after SMTP acceptance leaves 'sending'; never automatically resend it.
      const finalState =
        state === "failed" && job.attempts + 1 >= 3 ? "exhausted" : state;
      if (finalState !== "accepted")
        logCommerce(
          finalState === "unknown" ? "error" : "warn",
          "mail.unaccepted",
          {
            job: ref.id,
            purpose: job.purpose,
            state: finalState,
            attempts: job.attempts + 1,
          },
        );
      const batch = db.batch();
      batch.update(ref, {
        state: finalState,
        nextAttemptAt: Date.now() + 60000,
      });
      if (job.inquiryId)
        batch.update(db.collection("inquiries").doc(job.inquiryId), {
          mailState: finalState,
        });
      await batch.commit();
    }
    for (
      let i = 0;
      i < jobs.docs.length && Date.now() - started < 45000;
      i += 4
    )
      await Promise.allSettled(jobs.docs.slice(i, i + 4).map(deliver));
    if (!claimed) break;
  }
}
export async function queueRestockMail() {
  if (process.env.RESTOCK_EMAIL_ENABLED !== "true") return;
  const db = firebaseAdminDatabase();
  const { freshCaviar } = await import("../catalog/storefront");
  const products = await freshCaviar();
  let sets: Promise<PromoSetView[] | null> | undefined;
  let campaign:
    Promise<Awaited<ReturnType<typeof readManagedPromoCampaign>>> | undefined;
  let query: FirebaseFirestore.Query = db
    .collection("inquiries")
    .where("kind", "==", "notify")
    .where("status", "==", "new")
    .orderBy("createdAt");
  while (true) {
    const batch = await query.limit(100).get();
    for (const snapshot of batch.docs) {
      const initial = snapshot.data();
      if (initial.test === true) continue;
      const promo =
        typeof initial.targetId === "string" &&
        initial.targetId.startsWith("promo-sets/");
      let path: string;
      let offer: PromoSetView | undefined;
      const giftId =
        typeof initial.targetId === "string" &&
        initial.targetId.startsWith("gifts/")
          ? initial.targetId.slice(6)
          : undefined;
      if (giftId !== undefined) {
        if (!validCatalogId(giftId)) continue;
        path = "gifts/" + giftId;
      } else if (promo) {
        if (!promoEnabled() || usesLocalPromoSets()) continue;
        const currentCampaign = await (campaign ??=
          readManagedPromoCampaign(db));
        if (currentCampaign && kyivDate() > currentCampaign.endsOn) {
          await db.runTransaction(async (tx) => {
            if ((await tx.get(snapshot.ref)).get("status") === "new")
              tx.update(snapshot.ref, {
                status: "cancelled",
                mailState: "suppressed",
              });
          });
          continue;
        }
        if (!noticeInCampaign(currentCampaign, initial.createdAt)) continue;
        offer = (
          await (sets ??= restockedSets(products).catch(() => null))
        )?.find((s) => initial.targetId === "promo-sets/" + s.id);
        if (!offer?.stockQuantity || offer.version !== initial.promoVersion)
          continue;
        path = "promo-sets/" + offer.id;
      } else {
        const product = products.find((p) => p.id === initial.targetId);
        if (!product) continue;
        const variant = product.variants.find(
          (v) => v.id === initial.variantId,
        );
        if (
          initial.variantId
            ? !variant || !isVariantAvailable(variant)
            : !product.variants.some(isVariantAvailable)
        )
          continue;
        path = "products/" + encodeURIComponent(product.slug);
      }
      await db.runTransaction(async (tx) => {
        const d = (await tx.get(snapshot.ref)).data();
        if (
          !d ||
          d.status !== "new" ||
          d.test ||
          d.targetId !== initial.targetId ||
          d.variantId !== initial.variantId
        )
          return;
        if (giftId) {
          const gift = await tx.get(
            db
              .collection(catalogCollections["gift-sets"].published)
              .doc(giftId),
          );
          if (!gift.exists || gift.get("data")?.manualOutOfStock) return;
        }
        if (offer) {
          const { transactionalPromoOffer } =
            await import("../catalog/promo-sets");
          if (
            d.promoVersion !== offer.version ||
            !noticeInCampaign(
              await transactionalPromoOffer(tx, db, offer.id, offer.version),
              d.createdAt,
            )
          )
            return;
        }
        const locale: Locale = d.locale === "en" ? "en" : "ua";
        const url = new URL(
          `/${locale}/${path}`,
          process.env.SITE_URL ?? "https://caviar.net.ua",
        ).href;
        tx.create(db.collection("mailJobs").doc(`restock-${snapshot.id}`), {
          purpose: "restock",
          ...(offer
            ? { promoId: offer.id, promoVersion: offer.version }
            : giftId
              ? { giftId }
              : {
                  productId: d.targetId,
                  ...(d.variantId && { variantId: d.variantId }),
                }),
          inquiryId: snapshot.id,
          to: d.contact,
          name: d.name,
          locale,
          url,
          state: "pending",
          nextAttemptAt: Date.now(),
          attempts: 0,
          createdAt: Date.now(),
        });
        tx.update(snapshot.ref, { status: "processed", mailState: "pending" });
      });
    }
    if (batch.size < 100) break;
    query = query.startAfter(batch.docs.at(-1)!);
  }
}
