"use client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  cartItem,
  cartLine,
  sameOffer,
  type CartSet,
  cartSummary,
  changeQuantity,
  MAX_QUANTITY,
  MAX_CART_SUBTOTAL_MINOR,
  type CartLine,
} from "@/domain/cart";
import { findVariant, type Product, type Variant } from "@/domain/catalog";
import { cartEcommerceItems } from "@/domain/ecommerce";
import type { GiftView } from "@/domain/managed-catalog";
import {
  initialCheckout,
  type CheckoutInput,
  type DeliveryMethod,
} from "@/domain/checkout";
import type { Promotion } from "@/domain/promotion";
import { readSnapshot, save, parse, subscribe } from "./cart/storage";
import { useLocale } from "@/i18n/client";
import { postStorefrontJson } from "@/lib/storefront-request";
import { ecommerceReporter } from "./google-analytics";

export type CartChangeError =
  | { kind: "stock"; limit: number }
  | { kind: "subtotal" | "unavailable" | "changed" };
type Removal = { deadline: number; exiting: boolean };

type Overlay = {
  type:
    | "cart"
    | "checkout"
    | "menu"
    | "gift"
    | "post"
    | "write"
    | "notify"
    | "newsletter";
  value?: string;
  variantId?: string;
  targetLabel?: string;
  promoVersion?: string;
} | null;
type VariantUpdates = Partial<
  Record<string, Pick<Variant, "stockQuantity" | "priceMinor">>
>;

export function applyVariantUpdates(product: Product, updates: VariantUpdates) {
  if (Object.keys(updates).length === 0) return product;
  return {
    ...product,
    variants: product.variants.map((variant) => {
      const update = updates[variant.id];
      return update ? { ...variant, ...update } : variant;
    }),
  };
}

const emptySets: readonly CartSet[] = [];
interface StoreContextValue {
  sets: readonly CartSet[];
  campaignSets: readonly CartSet[];
  changed: readonly string[];
  markChanged: (ids: string[]) => void;
  products: readonly Product[];
  variantUpdates: VariantUpdates;
  gifts: readonly GiftView[];
  taxiEnabled: boolean;
  checkoutDraft: CheckoutInput;
  setCheckoutDraft: (data: CheckoutInput) => void;
  setCheckoutDelivery: (delivery: DeliveryMethod) => void;
  lines: CartLine[];
  promotion: Promotion | null;
  setPromotion: (promotion: Promotion | null) => void;
  summary: ReturnType<typeof cartSummary> & { setsPreviewOnly: boolean };
  overlay: Overlay;
  setOverlay: (overlay: Overlay) => void;
  setQuantity: (
    variantId: string,
    quantity: number,
    options?: { increment?: boolean; fitStock?: boolean },
  ) => Promise<CartChangeError | null>;
  completeOrder: (id: string, purchased: CartLine[]) => void;
  checkingQuantity: boolean;
  applyCartSnapshot: (snapshot: unknown) => void;
  removals: Record<string, Removal>;
  scheduleRemoval: (variantId: string) => void;
  undoRemoval: (variantId: string) => void;
}
const StoreContext = createContext<StoreContextValue | null>(null);
export function StoreProvider({
  taxiEnabled = false,
  children,
  products: catalogue,
  campaign,
  gifts,
  preserveUnknown,
}: {
  children: ReactNode;
  taxiEnabled?: boolean;
  campaign?: { checkout: boolean; deadline: number; sets: CartSet[] };
  products: readonly Product[];
  gifts: readonly GiftView[];
  preserveUnknown: boolean;
}) {
  const locale = useLocale();
  const [expired, setExpired] = useState(false);
  const [changed, markChanged] = useState<string[]>([]);
  const sets = (!expired && campaign?.sets) || emptySets;
  useEffect(() => {
    if (!campaign) return;
    let timer: number;
    function update() {
      window.clearTimeout(timer);
      const left = campaign!.deadline - Date.now();
      setExpired(left <= 0);
      if (left > 0)
        timer = window.setTimeout(update, Math.min(left, 2147483647));
    }
    update();
    window.addEventListener("pageshow", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pageshow", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, [campaign]);
  const [updates, setUpdates] = useState<VariantUpdates>({});
  const products = useMemo(
    () =>
      Object.keys(updates).length === 0
        ? catalogue
        : catalogue.map((product) => applyVariantUpdates(product, updates)),
    [catalogue, updates],
  );
  const raw = useSyncExternalStore(subscribe, readSnapshot, () => "[]");
  const lines = useMemo(
    () => parse(raw, products, preserveUnknown),
    [raw, products, preserveUnknown],
  );
  const [checkoutDraft, setCheckoutDraft] = useState(initialCheckout);
  const addresses = useRef<{
    taxi?: Pick<CheckoutInput, "city" | "address" | "taxiDetails">;
    np?: Omit<
      CheckoutInput,
      "name" | "phone" | "email" | "consent" | "payment" | "comment"
    >;
    branch?: { city?: string; address: string };
  }>({});
  function setCheckoutDelivery(delivery: DeliveryMethod) {
    const { name, phone, email, payment, comment, consent, ...current } =
      checkoutDraft;
    const common = { name, phone, email, payment, comment, consent };
    const saved = addresses.current;
    if (current.delivery === "taxi")
      saved.taxi = {
        city: current.city,
        address: current.address,
        taxiDetails: current.taxiDetails,
      };
    else {
      saved.np = current;
      if (current.delivery === "branch")
        saved.branch = { city: current.cityRef, address: current.address };
    }
    if (delivery === "taxi") {
      setCheckoutDraft({
        ...common,
        delivery,
        city: "",
        address: "",
        ...saved.taxi,
      });
      return;
    }
    const np = saved.np;
    const address =
      delivery === "courier"
        ? np?.street
        : saved.branch?.city === np?.cityRef
          ? saved.branch?.address
          : "";
    setCheckoutDraft({
      ...common,
      city: "",
      ...np,
      delivery,
      address: address ?? "",
    });
  }
  function completeOrder(id: string, purchased: CartLine[]) {
    const receipt = `ucb-cart-receipt-${id}`;
    try {
      if (sessionStorage.getItem(receipt)) return;
      sessionStorage.setItem(receipt, "1");
    } catch {
      /* Cart completion remains idempotent in this mounted view. */
    }
    const latest = parse(readSnapshot(), products, preserveUnknown);
    save(
      latest
        .map((line) => ({
          ...line,
          quantity: Math.max(
            0,
            line.quantity -
              (purchased.find((item) => sameOffer(item, line))?.quantity ?? 0),
          ),
        }))
        .filter((line) => line.quantity > 0),
    );
    setPromotion(null);
    addresses.current = {};
    setCheckoutDraft(initialCheckout);
    try {
      sessionStorage.removeItem("ucb-promo-code");
    } catch {
      /* Optional tab storage. */
    }
  }
  const [promotion, setPromotion] = useState<Promotion | null>(null);
  const hadCart = useRef(false);
  useEffect(() => {
    if (lines.length) hadCart.current = true;
    else if (hadCart.current || promotion) {
      setPromotion(null);
      try {
        sessionStorage.removeItem("ucb-promo-code");
      } catch {
        /* Storage may be unavailable. */
      }
      hadCart.current = false;
    }
  }, [lines.length, promotion]);
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [checkingQuantity, setCheckingQuantity] = useState(false);
  const check = useRef<AbortController | null>(null);
  const [removals, setRemovals] = useState<Record<string, Removal>>({});
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const active = timers.current;
    return () => {
      check.current?.abort();
      for (const timer of active.values()) clearTimeout(timer);
      active.clear();
    };
  }, []);

  const undoRemoval = useCallback((id: string) => {
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setRemovals((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
  }, []);

  function scheduleRemoval(id: string) {
    if (timers.current.has(id)) return;
    const original = parse(readSnapshot(), catalogue, preserveUnknown).find(
      (line) => line.variantId === id,
    );
    if (!original) return;
    const report = ecommerceReporter();
    const item = cartItem(id, products, sets);
    const deadline = Date.now() + 5000;
    setRemovals((current) => ({
      ...current,
      [id]: { deadline, exiting: false },
    }));
    timers.current.set(
      id,
      setTimeout(() => {
        setRemovals((current) => ({
          ...current,
          [id]: { deadline, exiting: true },
        }));
        timers.current.set(
          id,
          setTimeout(() => {
            const current = parse(readSnapshot(), catalogue, preserveUnknown);
            const next = current.filter(
              (line) =>
                !sameOffer(line, original) ||
                line.quantity !== original.quantity,
            );
            save(next);
            if (item && next.length < current.length)
              report?.(
                "remove_from_cart",
                cartEcommerceItems([original], products, sets),
              );
            undoRemoval(id);
          }, 220),
        );
      }, 5000),
    );
  }

  function applyCartSnapshot(snapshot: unknown) {
    if (!Array.isArray(snapshot)) return;
    const entries = snapshot.flatMap((row) =>
      typeof row?.id === "string" &&
      findVariant(catalogue, row.id) &&
      Number.isSafeInteger(row.limit) &&
      row.limit >= 0 &&
      Number.isSafeInteger(row.priceMinor) &&
      row.priceMinor >= 0
        ? [[row.id, { stockQuantity: row.limit, priceMinor: row.priceMinor }]]
        : [],
    );
    if (entries.length)
      setUpdates((current) => ({ ...current, ...Object.fromEntries(entries) }));
  }

  async function setQuantity(
    id: string,
    quantity: number,
    { increment = false, fitStock = false } = {},
  ): Promise<CartChangeError | null> {
    if (!Number.isSafeInteger(quantity) || quantity < (increment ? 1 : 0))
      return { kind: "unavailable" };
    const original = readSnapshot();
    const current = parse(original, products, preserveUnknown);
    const before = current.find((line) => line.variantId === id)?.quantity ?? 0;
    const next = increment ? before + quantity : quantity;
    const report = ecommerceReporter();
    const match = cartItem(id, products, sets);
    if (next <= before) {
      const changed = changeQuantity(current, id, next, products, sets);
      save(changed);
      const remaining =
        changed.find((line) => line.variantId === id)?.quantity ?? 0;
      if (match && remaining < before)
        report?.(
          "remove_from_cart",
          cartEcommerceItems(
            [cartLine(match, before - remaining)],
            products,
            sets,
          ),
        );
      return null;
    }
    if (!match || check.current || timers.current.has(id))
      return { kind: "unavailable" };

    const mixed =
      match.kind === "promo-sets" ||
      current.some((l) => l.version !== undefined);
    if (!before && current.length >= 100) return { kind: "unavailable" };
    if (next > MAX_QUANTITY) return { kind: "stock", limit: MAX_QUANTITY };
    const controller = new AbortController();
    check.current = controller;
    setCheckingQuantity(true);
    try {
      const { response, result } = await postStorefrontJson(
        "/api/cart/variant",
        locale,
        JSON.stringify({
          productId: match.id,
          variantId: id,
          ...(mixed && {
            items: current,
            target: cartLine(match, next),
            fitStock,
          }),
        }),
        { signal: controller.signal, timeout: 7000 },
      );
      if (
        controller.signal.aborted ||
        readSnapshot() !== original ||
        (mixed && campaign && Date.now() >= campaign.deadline)
      )
        return { kind: "unavailable" };
      if (response.status === 409 && Array.isArray(result?.changed)) {
        markChanged(result.changed);
        return { kind: "changed" };
      }
      const limit = result?.limit;
      const price = result?.priceMinor;
      if (
        !response.ok ||
        !Number.isSafeInteger(limit) ||
        limit < 0 ||
        limit > MAX_QUANTITY
      )
        return { kind: "unavailable" };
      if (price !== null && (!Number.isSafeInteger(price) || price < 0))
        return { kind: "unavailable" };

      const priceMinor = price ?? match.priceMinor;
      const update = { stockQuantity: limit, priceMinor };
      if (mixed) {
        applyCartSnapshot(result.snapshot);
        if (result.overLimit) return { kind: "subtotal" };
        if (
          result.unavailable?.some((key: string) => key !== id) &&
          next <= limit
        )
          return { kind: "changed" };
      } else setUpdates((values) => ({ ...values, [id]: update }));
      const accepted = fitStock ? Math.min(next, limit) : next;
      if (accepted > limit || accepted <= before)
        return { kind: "stock", limit };

      if (timers.current.has(id)) return { kind: "unavailable" };
      const otherLines = current.filter((l) => l.variantId !== id);
      if (
        cartSummary(otherLines, products, sets).subtotalMinor +
          priceMinor * accepted >
        MAX_CART_SUBTOTAL_MINOR
      )
        return { kind: "subtotal" };

      const line = cartLine(match, accepted);
      save(
        before
          ? current.map((item) => (item.variantId === id ? line : item))
          : [...current, line],
      );
      report?.(
        "add_to_cart",
        cartEcommerceItems(
          [cartLine(match, accepted - before)],
          products,
          sets,
          priceMinor,
        ),
      );
      return null;
    } catch {
      return { kind: "unavailable" };
    } finally {
      check.current = null;
      if (!controller.signal.aborted) setCheckingQuantity(false);
    }
  }
  const summary = {
    ...cartSummary(lines, products, sets),
    setsPreviewOnly: !!sets.length && !campaign?.checkout,
  };
  if (
    lines.some(
      (l) =>
        (l.version !== undefined && !campaign?.checkout) ||
        changed.includes(l.variantId),
    )
  )
    summary.canCheckout = false;
  return (
    <StoreContext.Provider
      value={{
        products,
        variantUpdates: updates,
        gifts,
        checkoutDraft,
        taxiEnabled,
        setCheckoutDraft,
        setCheckoutDelivery,
        lines,
        promotion,
        setPromotion,
        summary,
        sets,
        campaignSets: campaign?.sets ?? emptySets,
        changed,
        markChanged,
        overlay,
        setOverlay,
        setQuantity,
        completeOrder,
        checkingQuantity,
        applyCartSnapshot,
        removals,
        scheduleRemoval,
        undoRemoval,
      }}
    >
      {children}
    </StoreContext.Provider>
  );
}
export function useStore() {
  const value = useContext(StoreContext);
  if (!value) throw new Error("StoreProvider is required");
  return value;
}
