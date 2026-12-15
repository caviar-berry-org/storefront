"use client";
import { useId, useRef, useState } from "react";
import { useTranslator } from "@/i18n/client";
import { lineLimit, MAX_CART_SUBTOTAL_MINOR } from "@/domain/cart";
import { useStore, type CartChangeError } from "../store-provider";
import { PromoPanel } from "../promo-period";
import { CartFeedback } from "../cart-feedback";
import { Quantity } from "../quantity";
import { ui } from "@/components/ui/styles";
import s from "@/styles/storefront/promo-buy.module.css";

export function SetPurchase({
  id,
  version,
  price,
  detail = false,
}: {
  id: string;
  version: string;
  price: number;
  detail?: boolean;
}) {
  const {
    lines,
    products,
    sets,
    setQuantity,
    summary,
    setOverlay,
    checkingQuantity,
    changed,
    campaignSets,
  } = useStore();
  const feedbackId = useId();
  const lastAdd = useRef(0);
  const [quantity, choose] = useState(1);
  const [error, setError] = useState<CartChangeError | null>(null);
  const [pending, setPending] = useState(false);
  const t = useTranslator();
  const set = sets.find((row) => row.variantId === id);
  if (!set && campaignSets.length)
    return (
      <p className={s.notice} role="status">
        {t("promoSet.ended")}
      </p>
    );
  if (
    !set ||
    set.version !== version ||
    price !== set.priceMinor ||
    changed.includes(id)
  )
    return (
      <p className={s.notice} role="status">
        {t("promoSet.changed")}
      </p>
    );
  const inCart = lines.find((l) => l.variantId === id)?.quantity ?? 0;
  const left = lineLimit(id, lines, products, sets) - inCart;
  const budget = Math.floor(
    (MAX_CART_SUBTOTAL_MINOR - summary.subtotalMinor) / price,
  );
  const available = Math.max(0, Math.min(left, budget));
  const amount = Math.min(quantity, Math.max(1, available));
  const issue: CartChangeError | null = available
    ? error
    : budget < 1
      ? { kind: "subtotal" }
      : { kind: "stock", limit: 0 };
  const button = (
    <>
      <button
        type="button"
        className={"b-btn " + ui.bBtn + " " + s.buy}
        disabled={checkingQuantity || pending || !available}
        aria-describedby={issue ? feedbackId : undefined}
        aria-busy={pending}
        onClick={async () => {
          if (
            pending ||
            checkingQuantity ||
            !available ||
            Date.now() - lastAdd.current < 350
          )
            return;
          lastAdd.current = Date.now();
          setPending(true);
          setError(null);
          const result = await setQuantity(id, amount, { increment: true });
          setPending(false);
          if (result) {
            lastAdd.current = 0;
            setError(result);
          } else {
            choose(1);
            setOverlay({ type: "cart" });
          }
        }}
      >
        <span aria-hidden={pending}>
          {t(detail ? "product.addToCart" : "promoSet.buy")}
        </span>
        {pending && <span>{t("cart.checking")}</span>}
      </button>
      {issue && (
        <p role="status" id={feedbackId} className={s.feedback}>
          {issue.kind === "unavailable" ? (
            t("promoSet.retryStock")
          ) : issue.kind === "changed" ? (
            t("cart.reviewStock")
          ) : (
            <CartFeedback isSet error={issue} />
          )}
        </p>
      )}
    </>
  );
  return detail ? (
    <div className={s.purchase}>
      <Quantity
        className={s.quantity}
        value={amount}
        max={available}
        label={t("cart.setQuantity", { name: set.name })}
        busy={checkingQuantity}
        rangeMessage={t("cart.availableUnits", { value1: available })}
        onChange={(value) => {
          choose(value);
          setError(null);
        }}
      />
      <PromoPanel>{button}</PromoPanel>
    </div>
  ) : (
    <div className={s.action}>{button}</div>
  );
}
