"use client";
import {
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type CSSProperties,
} from "react";
import { useLocale, useTranslator } from "@/i18n/client";
import { localizedPath } from "@/i18n/routing";
import { useStore, type CartChangeError } from "../store-provider";
import { Jar } from "../jar";
import { Quantity } from "../quantity";
import { CartFeedback } from "../cart-feedback";
import { AnimatedAmount } from "./animated-amount";
import { usePathname } from "next/navigation";
import {
  MAX_QUANTITY,
  type CartLine,
  cartItem,
  cartLine,
  sameOffer,
  lineLimit,
} from "@/domain/cart";
import { formatMoney } from "@/lib/format-money";

export function CartItem({ line }: { line: CartLine }) {
  const pathname = usePathname();
  const t = useTranslator();
  const locale = useLocale();
  const {
    products,
    sets,
    lines,
    changed,
    campaignSets,
    removals,
    scheduleRemoval,
    undoRemoval,
    setQuantity,
    setOverlay,
    checkingQuantity,
  } = useStore();
  const id = line.variantId;
  const removal = removals[id];
  const [error, setError] = useState<CartChangeError | null>(null);
  const match = cartItem(id, products, sets);
  const isSet = match?.kind === "promo-sets";
  const productHref = match
    ? localizedPath(
        locale,
        isSet ? "/promo-sets/" + match.id : "/products/" + match.product.slug,
      )
    : "";
  const stale =
    changed.includes(id) ||
    (!!match && !sameOffer(line, cartLine(match, line.quantity)));
  const limit = stale ? 0 : lineLimit(id, lines, products, sets);
  const row = useRef<HTMLDivElement>(null);
  const remove = useRef<HTMLButtonElement>(null);
  const undo = useRef<HTMLButtonElement>(null);
  const moveFocus = useRef(false);

  function requestRemoval() {
    moveFocus.current = true;
    setError(null);
    scheduleRemoval(id);
  }

  function openProduct(event: MouseEvent<HTMLAnchorElement>) {
    if (
      pathname !== productHref ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    event.preventDefault();
    setOverlay(null);
  }

  useEffect(() => {
    if (removal?.exiting && row.current?.contains(document.activeElement))
      document.getElementById("cart-heading")?.focus({ preventScroll: true });
    else if (moveFocus.current)
      (removal ? undo.current : remove.current)?.focus({ preventScroll: true });
    moveFocus.current = false;
  }, [removal]);

  return (
    <div
      className="cart-row"
      ref={row}
      data-exiting={removal?.exiting || undefined}
    >
      <div className="cart-row-inner">
        <article
          className="ci"
          style={
            {
              "--plate":
                match?.kind === "caviar" ? match.product.plate : undefined,
            } as CSSProperties
          }
          data-pending={Boolean(removal) || undefined}
        >
          <div className="ci-content" inert={Boolean(removal)}>
            {match && (
              <a
                className="mini"
                href={productHref}
                onClick={openProduct}
                aria-label={match.name}
                tabIndex={-1}
              >
                {isSet ? (
                  <svg
                    width="40"
                    height="40"
                    viewBox="0 0 32 32"
                    fill="none"
                    stroke="currentColor"
                    aria-hidden="true"
                  >
                    <path d="M3 10h26v5H3zM5 15v13h22V15M16 10v18M16 10C3 11 6 -3 16 10C26 -3 29 11 16 10Z" />
                  </svg>
                ) : (
                  <Jar product={match.product} sizes="52px" />
                )}
              </a>
            )}
            <div className="ci-heading" data-unavailable={!match || undefined}>
              {match ? (
                <h3>
                  <a
                    href={productHref}
                    onClick={openProduct}
                    className="ci-product-link"
                  >
                    {match.name}
                  </a>
                </h3>
              ) : (
                <p role="status">
                  {line.version ? (
                    <>
                      {campaignSets.find((s) => s.variantId === id)?.name ??
                        t("promoSet.kind")}{" "}
                      × {line.quantity} · {t("cart.setEnded")}
                    </>
                  ) : (
                    t("cart.paragraph3")
                  )}
                </p>
              )}
              <button
                ref={remove}
                className="ci-remove"
                type="button"
                aria-label={
                  match
                    ? isSet
                      ? t("cart.removeSet", { name: match.name })
                      : t("cart.removeLine", {
                          name: match.name,
                          weight: match.variant.weightGrams,
                        })
                    : t("cart.removeUnavailable")
                }
                onClick={requestRemoval}
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 16 16"
                  width="16"
                  height="16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                >
                  <path d="m3 3 10 10M13 3 3 13" />
                </svg>
              </button>
            </div>
            {match && (
              <>
                <div>
                  <p className="muted">
                    {isSet
                      ? t("cart.setUnit")
                      : match.variant.weightGrams + t("cart.paragraph2")}
                    {formatMoney(match.priceMinor, locale)}
                  </p>
                  <Quantity
                    value={line.quantity}
                    min={0}
                    max={limit}
                    className="mt-2"
                    busy={checkingQuantity}
                    feedback={
                      (stale ||
                        error ||
                        (line.quantity >= limit && limit < MAX_QUANTITY)) && (
                        <span
                          className={
                            error && error.kind !== "stock"
                              ? "cart-line-feedback"
                              : undefined
                          }
                        >
                          <CartFeedback
                            isSet={isSet}
                            error={
                              stale
                                ? { kind: "changed" }
                                : (error ?? { kind: "stock", limit })
                            }
                            onClose={() => setOverlay(null)}
                          />
                        </span>
                      )
                    }
                    onChange={async (quantity, manual) => {
                      if (quantity === 0) requestRemoval();
                      else
                        setError(
                          await setQuantity(id, quantity, { fitStock: manual }),
                        );
                    }}
                    label={
                      isSet
                        ? t("cart.setQuantity", { name: match.name })
                        : t("cart.text3", {
                            value1: match.name,
                            value2: match.variant.weightGrams,
                          })
                    }
                    rangeMessage={
                      limit
                        ? t(
                            isSet
                              ? "cart.availableUnits"
                              : "cart.quantityLimit",
                            { value1: limit },
                          )
                        : t("cart.paragraph3")
                    }
                  />
                </div>
                <p className="ci-sum">
                  <AnimatedAmount
                    amount={match.priceMinor * line.quantity}
                    locale={locale}
                  />
                </p>
              </>
            )}
          </div>
          {removal && (
            <div className="ci-undo" inert={removal.exiting}>
              <span className="sr" role="status">
                {t("cart.removalPending")}
              </span>
              <RemovalCountdown deadline={removal.deadline} />
              <button
                ref={undo}
                type="button"
                onClick={() => {
                  moveFocus.current = true;
                  undoRemoval(id);
                }}
              >
                {t("cart.undo")}
              </button>
            </div>
          )}
        </article>
      </div>
    </div>
  );
}

function RemovalCountdown({ deadline }: { deadline: number }) {
  const t = useTranslator();
  const [seconds, setSeconds] = useState(() =>
    Math.max(0, Math.ceil((deadline - Date.now()) / 1000)),
  );
  useEffect(() => {
    const timer = setInterval(
      () => setSeconds(Math.max(0, Math.ceil((deadline - Date.now()) / 1000))),
      100,
    );
    return () => clearInterval(timer);
  }, [deadline]);
  return <span aria-hidden="true">{t("cart.countdown", { seconds })}</span>;
}
