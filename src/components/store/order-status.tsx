"use client";
import type { DeliveryMethod } from "@/domain/checkout";
import { contacts } from "@/content/contacts";
import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslator } from "@/i18n/client";
import { useStore } from "./store-provider";
import { formatMoney } from "@/lib/format-money";
import {
  orderLineLabel,
  type OrderLine,
  type PaymentStatus,
} from "@/domain/orders";
import { StorefrontLink } from "./storefront-link";
import { Arrow } from "@/components/ui/arrow";
import { ui } from "@/components/ui/styles";
import { purchasePath } from "@/domain/ecommerce";
import {
  getCurrentConsent,
  subscribeToConsent,
  useConsent,
} from "./consent/consent-provider";

/** One row per channel, so phones wrap cleanly and every entry is tappable. */
const contactRows = [
  { href: `mailto:${contacts.email}`, label: contacts.email },
  ...contacts.phones.map((phone) => ({
    href: `tel:${phone.tel}`,
    label: phone.display,
  })),
];

type Receipt = {
  id: string;
  number: string;
  status: string;
  payment: PaymentStatus;
  method: "online" | "iban";
  totalMinor: number;
  discountMinor: number;
  lines: OrderLine[];
  pageUrl?: string;
  appUrl?: string;
  invoiceState?: string;
  syncUnavailable?: boolean;
  delivery?: {
    method: DeliveryMethod;
    city: string;
    destination: string;
    trackingNumber?: string;
  };
};
export function OrderStatusView({ id }: { id: string }) {
  const t = useTranslator();
  const locale = useLocale();
  const { consent, purchaseAvailable } = useConsent();
  const purchaseGrant = purchaseAvailable ? consent?.purchaseGrant : undefined;
  const { completeOrder, setOverlay } = useStore();
  const [order, setOrder] = useState<Receipt | null>(null);
  const [error, setError] = useState<"private" | "unavailable" | null>(null);
  // Polling is bounded, so the page must offer a way back instead of looking
  // live while it has quietly stopped asking.
  const [attempt, setAttempt] = useState(0);
  const [stalled, setStalled] = useState(false);
  const complete = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;
    const load = async () => {
      try {
        const response = await fetch(`/api/orders/${id}`, {
          // A manual refresh asks the provider again; the first automatic load
          // only reads what we already know.
          method: attempts === 0 && attempt === 0 ? "GET" : "POST",
          signal: controller.signal,
          cache: "no-store",
        });
        if (!response.ok) {
          setError(response.status === 404 ? "private" : "unavailable");
          return;
        }
        const data: Receipt = await response.json();
        if (controller.signal.aborted) return;
        setOrder(data);
        setError(data.syncUnavailable ? "unavailable" : null);
        if (data.method === "online" && data.payment === "pending") {
          if (attempts++ < 20)
            timer = setTimeout(load, attempts === 1 ? 1000 : 15000);
          else setStalled(true);
        }
      } catch {
        if (!controller.signal.aborted) setError("unavailable");
      }
    };
    void load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [id, attempt]);
  const paid = order?.payment === "paid";
  useEffect(() => {
    if (!paid || !purchaseGrant) return;
    const controller = new AbortController();
    let requested = false;
    function report() {
      if (
        requested ||
        controller.signal.aborted ||
        !navigator.onLine ||
        getCurrentConsent()?.purchaseGrant !== purchaseGrant
      )
        return;
      requested = true;
      void fetch(purchasePath(id), {
        method: "POST",
        cache: "no-store",
        signal: controller.signal,
      }).catch(() => {
        requested = false;
      });
    }
    const unsubscribe = subscribeToConsent(() => {
      if (getCurrentConsent()?.purchaseGrant !== purchaseGrant)
        controller.abort();
    });
    window.addEventListener("online", report);
    report();
    return () => {
      controller.abort();
      unsubscribe();
      window.removeEventListener("online", report);
    };
  }, [id, paid, purchaseGrant]);
  useEffect(() => {
    if (
      order &&
      !complete.current &&
      !["dispute", "cancelled"].includes(order.status) &&
      (order.method === "iban" || order.payment === "paid")
    ) {
      complete.current = true;
      completeOrder(
        id,
        order.lines.map((line) =>
          line.kind === "promo-sets"
            ? {
                variantId: line.variantId,
                quantity: line.quantity,
                version: line.version,
                priceMinor: line.unitPriceMinor,
              }
            : line,
        ),
      );
    }
  }, [order, id, completeOrder]);
  const heading =
    order?.status === "cancelled"
      ? "order.cancelled"
      : order?.status === "dispute"
        ? "order.review"
        : order?.payment === "paid"
          ? "order.paid"
          : order?.payment === "refunded"
            ? "order.refunded"
            : order?.payment === "failed"
              ? "order.failed"
              : order?.method === "iban"
                ? "order.created"
                : "order.pending";
  const confirmed = heading === "order.created" || heading === "order.paid";
  const taxi = order?.delivery?.method === "taxi";
  return (
    <section className="mx-auto min-h-[80svh] max-w-3xl px-5 pt-36 pb-16 max-[640px]:pt-[calc(var(--detail-header-clearance)+24px)]">
      <h1
        className={`h2 mb-3 text-balance ${confirmed ? "text-[var(--b-gold-d)]" : ""}`}
        aria-live="polite"
      >
        {order ? t(heading) : t(error ? "order.heading" : "order.loading")}
      </h1>
      {order ? (
        <>
          <p className="mb-4 text-sm font-medium [overflow-wrap:anywhere]">
            {t("order.number", { number: order.number })}
          </p>
          {confirmed && (
            <div className="mb-5">
              <p>{t("order.thanks")}</p>
              <p className="mt-1 text-base text-[var(--b-mute)]">
                {t(
                  taxi
                    ? "order.taxi"
                    : paid
                      ? "order.followUp"
                      : "order.transfer",
                )}
              </p>
            </div>
          )}
          <ul className="divide-y divide-black/10 border-y border-black/10">
            {order.lines.map((line) => (
              <li
                key={line.variantId}
                className="flex justify-between gap-4 py-4"
              >
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {orderLineLabel(line, t("common.grams"))} × {line.quantity}
                </span>
                <span className="shrink-0 tabular-nums">
                  {formatMoney(line.quantity * line.unitPriceMinor, locale)}
                </span>
              </li>
            ))}
          </ul>
          {order.discountMinor > 0 && (
            <p className="mt-4">
              {t("order.discount")}: −{formatMoney(order.discountMinor, locale)}
            </p>
          )}
          <p className="mt-4 flex flex-wrap justify-between gap-x-3 text-xl font-medium">
            <span>
              {t(
                heading === "order.paid"
                  ? "order.amountPaid"
                  : heading === "order.created" || heading === "order.pending"
                    ? "cart.total"
                    : "order.amount",
              )}
            </span>
            <strong className="font-semibold tabular-nums">
              {formatMoney(order.totalMinor, locale)}
            </strong>
          </p>
          {order.delivery && (
            <div className="mt-5 [overflow-wrap:anywhere]">
              <p className="text-base">
                {order.delivery.city}, {order.delivery.destination}
              </p>
              <p className="mt-1 text-sm text-[var(--b-mute)]">
                {taxi ? (
                  <>
                    {t("delivery.taxiLabel")}.{" "}
                    {t(confirmed ? "delivery.taxiFare" : "delivery.taxiHint")}
                  </>
                ) : (
                  t("order.deliveryNote")
                )}
              </p>
            </div>
          )}
          {heading === "order.pending" && (
            <div className="mt-8 space-y-4">
              {order.pageUrl ? (
                <>
                  <a
                    href={order.pageUrl}
                    className="btn inline-flex min-h-12 items-center justify-center px-7"
                  >
                    {t("payment.pay")}
                  </a>
                  <p className="text-sm text-black/65">
                    {t("payment.options")}
                  </p>
                  {order.appUrl && (
                    <a
                      href={order.appUrl}
                      className="inline-block min-h-11 underline underline-offset-4"
                    >
                      {t("payment.mono")}
                    </a>
                  )}
                </>
              ) : (
                <p role="status">{t("order.invoiceUnknown")}</p>
              )}
            </div>
          )}
        </>
      ) : null}
      {error && (
        <p role="alert" className="mt-5 text-red-800">
          {t(error === "private" ? "order.private" : "order.unavailable")}
        </p>
      )}
      {error !== "private" && (stalled || error === "unavailable") && (
        <button
          type="button"
          className="mt-3 min-h-11 underline underline-offset-4"
          onClick={() => {
            setStalled(false);
            setError(null);
            setAttempt((value) => value + 1);
          }}
        >
          {t("order.retry")}
        </button>
      )}
      {order?.payment === "failed" && (
        <button
          type="button"
          className="mt-5 min-h-11 underline"
          onClick={() => setOverlay({ type: "cart" })}
        >
          {t("order.backToCart")}
        </button>
      )}
      <div className="mt-7 text-sm">
        <p className="text-[var(--b-mute)]">{t("order.questions")}</p>
        <ul className="mt-1 grid gap-0.5">
          {contactRows.map(({ href, label }) => (
            <li key={href}>
              <a
                className="inline-flex min-h-11 items-center underline underline-offset-4"
                href={href}
              >
                {label}
              </a>
            </li>
          ))}
        </ul>
      </div>
      <div className="mt-6 flex flex-wrap items-end gap-x-10 gap-y-4 max-[640px]:pr-16">
        <StorefrontLink className={`b-link ${ui.bLink}`} section="top">
          {t("order.home")}
          <Arrow />
        </StorefrontLink>
        <StorefrontLink className={`b-link ${ui.bLink}`} section="ikra">
          {t("about.link1")}
          <Arrow />
        </StorefrontLink>
      </div>
    </section>
  );
}
