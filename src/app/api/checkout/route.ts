import { deliverMailJobs } from "@/lib/server/mail/jobs";
import { after } from "next/server";
import { cookies } from "next/headers";
import { formatMoney } from "@/lib/format-money";
import { isLocale } from "@/i18n/routing";
import {
  cartSummary,
  cartItem,
  MAX_CART_SUBTOTAL_MINOR,
  validCartItems,
} from "@/domain/cart";
import {
  validateCheckout,
  contactFields,
  taxiLine,
  normalizePhone,
  type CheckoutInput,
} from "@/domain/checkout";
import { freshPromoSets } from "@/lib/server/catalog/promo-sets";
import { cartSnapshot } from "@/lib/server/catalog/cart-snapshot";
import { attributionCookie, readAttribution } from "@/domain/attribution";
import { consentCookie, consentedTo } from "@/domain/consent";
import { purchasePath } from "@/domain/ecommerce";
import { tracking } from "@/content/tracking";
import { normalizePromotionCode } from "@/domain/promotion";
import { freshCaviar } from "@/lib/server/catalog/storefront";
import {
  createOrder,
  CheckoutFailure,
} from "@/lib/server/checkout/create-order";
import { recordDeliveryFailure } from "@/lib/server/checkout/delivery-incident";
import { DirectoryFailure } from "@/lib/server/delivery/directory-client";
import { ensureInvoice } from "@/lib/server/checkout/payment";
import { errorLabel, logCommerce } from "@/lib/server/observability";
import { notify } from "@/lib/server/notify/telegram";
import { ownerTicket, repeatLead } from "@/lib/server/notify/ticket";
import { ownerOrderFields } from "@/lib/server/mail/templates";
import { deliverOrderNotifications } from "@/lib/server/orders/notifications";
import {
  logPurchaseSkip,
  purchaseAnalyticsSecret,
  purchaseConsent,
  purchaseContextMaxAge,
  purchaseCookieName,
  sealPurchaseContext,
} from "@/lib/server/purchase-analytics";
import {
  formError,
  formGuard,
  formTranslator,
  isRecord,
  readFormRequest,
} from "@/lib/server/form-request";

/**
 * Generous: a real buyer retries after a declined card or a lost connection,
 * and must never be locked out of their own purchase. The point is to stop a
 * script paying for stock transactions, not to ration a customer.
 */
const budget = { limit: 15, windowMs: 600_000 };

export async function POST(request: Request) {
  const t = formTranslator(request);
  const requestedLocale =
    request.headers.get("X-Storefront-Locale") ?? undefined;
  const locale = isLocale(requestedLocale) ? requestedLocale : "ua";
  const refused = formGuard(request, t, "checkout", budget);
  if (refused) return refused;
  const input = await readFormRequest(request);
  if ("status" in input)
    return formError(t, input.status, "INVALID_REQUEST", input.message);
  if (input.data.website !== undefined && input.data.website !== "")
    return formError(t, 400, "INVALID_REQUEST", "forms.invalidRequest");
  const key = request.headers.get("Idempotency-Key");
  if (!key || !/^[a-f0-9-]{36}$/i.test(key))
    return formError(t, 400, "INVALID_REQUEST", "forms.invalidRequest");
  const {
    contact,
    items,
    promoCode,
    expectedSubtotalMinor,
    expectedTotalMinor,
  } = input.data;
  if (!isRecord(contact))
    return formError(t, 400, "INVALID_REQUEST", "forms.invalidRequest");
  const errors = validateCheckout(contact, t);
  if (Object.keys(errors).length)
    return formError(t, 422, "INVALID_CONTACT", "checkout.text1", errors);
  if (
    !validCartItems(items) ||
    !items.length ||
    !Number.isSafeInteger(expectedSubtotalMinor) ||
    !Number.isSafeInteger(expectedTotalMinor) ||
    Number(expectedTotalMinor) < 1
  )
    return formError(t, 422, "INVALID_CART", "checkout.invalidCart");
  const code =
    promoCode === undefined ? undefined : normalizePromotionCode(promoCode);
  if (code === null)
    return formError(t, 422, "INVALID_PROMO", "cart.invalidPromo");
  const selected = contact as unknown as CheckoutInput;
  const allowed = new Set<string>(contactFields(selected.delivery));
  if (Object.keys(contact).some((k) => !allowed.has(k)))
    return formError(t, 400, "INVALID_REQUEST", "forms.invalidRequest");
  const taxi = selected.delivery === "taxi";
  const normalized: CheckoutInput = {
    name: selected.name.trim(),
    phone: normalizePhone(selected.phone)!,
    email: selected.email.trim().toLowerCase(),
    city: taxi ? taxiLine(selected.city) : selected.city.trim(),
    address: taxi ? taxiLine(selected.address) : selected.address.trim(),
    ...(taxi && { taxiDetails: taxiLine(selected.taxiDetails ?? "") }),
    delivery: selected.delivery,
    payment: selected.payment ?? "online",
    comment: selected.comment ?? "",
    consent: true,
    ...(typeof selected.cityRef === "string" && { cityRef: selected.cityRef }),
    ...(selected.delivery === "branch" &&
      typeof selected.branchRef === "string" && {
        branchRef: selected.branchRef,
      }),
    ...(selected.delivery === "courier" && {
      street: selected.street ?? "",
      streetRef: selected.streetRef ?? "",
      house: selected.house ?? "",
      apartment: selected.apartment ?? "",
      entrance: selected.entrance ?? "",
      floor: selected.floor ?? "",
      courierComment: selected.courierComment ?? "",
    }),
  };
  const jar = await cookies();
  // Analytics data: a marker without consent is ignored, however it got there.
  const attribution = consentedTo(
    jar.get(consentCookie)?.value,
    tracking.consentVersion,
    "analytics",
  )
    ? readAttribution(jar.get(attributionCookie)?.value)
    : null;
  try {
    const order = await createOrder(
      {
        contact: normalized,
        items,
        locale,
        ...(attribution && { attribution }),
        expectedSubtotalMinor: Number(expectedSubtotalMinor),
        expectedTotalMinor: Number(expectedTotalMinor),
        ...(code && { promoCode: code }),
      },
      key,
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local",
    );
    (await cookies()).set(`ucb-order-${order.id}`, key, {
      httpOnly: true,
      sameSite: "lax",
      secure: new URL(request.url).protocol === "https:",
      path: "/",
      maxAge: 90 * 86400,
    });
    // An earlier request created it: same idempotency key, same cart.
    const replayed = "replayed" in order;
    if (!replayed && request.headers.get("origin") === tracking.google.origin) {
      try {
        const secret = purchaseAnalyticsSecret();
        if (!secret) logPurchaseSkip("checkout", "disabled");
        else {
          const grant = purchaseConsent(jar.get(consentCookie)?.value);
          if (!grant) logPurchaseSkip("checkout", "grant_missing");
          else if (!input.data.purchase)
            logPurchaseSkip("checkout", "identifiers_missing");
          else {
            const token = sealPurchaseContext(
              secret,
              order,
              grant,
              input.data.purchase,
            );
            if (token) {
              jar.set(purchaseCookieName(order.id), token, {
                httpOnly: true,
                secure: true,
                sameSite: "lax",
                path: purchasePath(order.id),
                maxAge: purchaseContextMaxAge,
              });
              console.info("[ga4.purchase] checkout context_saved");
            } else logPurchaseSkip("checkout", "context_invalid");
          }
        }
      } catch {
        logPurchaseSkip("checkout", "context_unavailable");
      }
    }
    after(async () => {
      await Promise.allSettled([
        deliverOrderNotifications(order.id),
        deliverMailJobs(),
        // After the transaction: a retry would announce it twice. A card
        // order is announced from `applyPayment`, once the money is there.
        order.payment.method === "online" ||
        (replayed && order.delivery?.method === "taxi")
          ? Promise.resolve(false)
          : notify(
              "order",
              order.number,
              ownerTicket(ownerOrderFields(order)),
              {
                // Every order is its own news, so nothing is throttled away.
                throttleKey: order.id,
                taxi: order.delivery?.method === "taxi",
                disclose: true,
                ...(replayed && { lead: repeatLead.order }),
              },
            ),
      ]);
    });
    const payable = await ensureInvoice(order);
    return Response.json(
      {
        orderId: order.id,
        returnPath: `/${locale}/order/${order.id}`,
        ...(payable.payment.status === "pending" &&
          payable.payment.pageUrl && { paymentUrl: payable.payment.pageUrl }),
      },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (!taxi && error instanceof DirectoryFailure) {
      const at = Date.now();
      after(async () => {
        await recordDeliveryFailure(
          {
            key,
            locale,
            contact: normalized,
            items,
            totalMinor: Number(expectedTotalMinor),
          },
          error,
          at,
        );
      });
      return formError(
        t,
        503,
        "DELIVERY_UNAVAILABLE",
        "checkout.deliveryUnavailable",
      );
    }
    if (error instanceof CheckoutFailure) {
      if (error.code === "DELIVERY")
        return formError(
          t,
          422,
          "INVALID_CONTACT",
          "checkout.text1",
          taxi
            ? { delivery: t("delivery.taxiUnavailable") }
            : normalized.delivery === "courier"
              ? { street: t("delivery.selectStreet") }
              : { address: t("delivery.selectBranch") },
        );
      if (error.code === "PROMO")
        return formError(t, 422, "INVALID_PROMO", "cart.promoRejected");
      if (error.code === "UNPAID") {
        // The shop-wide limit tripping means unpaid orders are piling up: worth
        // a human's attention. One contact over its daily allowance is routine.
        logCommerce(
          error.detail === "outstanding" ? "error" : "warn",
          "checkout.unpaid_refused",
          { locale, payment: normalized.payment, reason: error.detail },
        );
        // One message for both limits, so it never tells a stranger whether an
        // address has placed orders today.
        return formError(t, 422, "INVALID_CONTACT", "checkout.text1", {
          payment: t("checkout.unpaidUnavailable"),
        });
      }
      if (error.code === "LIMIT") {
        logCommerce("warn", "checkout.limited", { locale });
        return formError(t, 429, "RATE_LIMITED", "newsletter.rateLimited");
      }
      if (error.code === "CONFLICT") {
        logCommerce(
          "warn",
          "checkout.conflict",
          { reason: "idempotency", code: "REQUEST_CONFLICT" },
          { alert: false },
        );
        return formError(t, 409, "REQUEST_CONFLICT", "forms.invalidRequest");
      }
      if (error.code === "STOCK") {
        const products = await freshCaviar(locale).catch(() => null);
        if (products) {
          const sets = items.some((l) => l.version !== undefined)
            ? await freshPromoSets(products, locale).catch(() => null)
            : [];
          if (!sets)
            return formError(
              t,
              503,
              "CART_CHECK_UNAVAILABLE",
              "cart.checkUnavailable",
            );
          const summary = cartSummary(items, products, sets);
          const errors = Object.fromEntries(
            summary.unavailable.map((id) => {
              const item = cartItem(id, products, sets);
              return [
                id,
                item
                  ? item.name + " — " + t("checkout.changed")
                  : t(
                      id.startsWith("promo-")
                        ? "cart.setEnded"
                        : "cart.paragraph3",
                    ),
              ];
            }),
          );
          const code = summary.overLimit ? "CART_LIMIT" : "CART_UNAVAILABLE";
          logCommerce(
            "warn",
            "checkout.conflict",
            { reason: error.detail, code },
            { alert: false },
          );
          return Response.json(
            {
              code,
              message: summary.overLimit
                ? t("cart.subtotalLimit", {
                    limit: formatMoney(MAX_CART_SUBTOTAL_MINOR, locale),
                  })
                : t("checkout.changed"),
              ...cartSnapshot(items, products, sets),
              missingSets: summary.unavailable.filter(
                (id) =>
                  id.startsWith("promo-") &&
                  !sets.some((s) => s.variantId === id),
              ),
              errors,
            },
            { status: 409, headers: { "Cache-Control": "no-store" } },
          );
        }
      }
    }
    logCommerce("error", "checkout.unavailable", {
      locale,
      payment: normalized.payment,
      delivery: normalized.delivery,
      lines: items.length,
      cause:
        error instanceof CheckoutFailure
          ? `CheckoutFailure:${error.code}`
          : errorLabel(error),
    });
    return formError(t, 503, "CHECKOUT_UNAVAILABLE", "checkout.unavailable");
  }
}

export const maxDuration = 60;
