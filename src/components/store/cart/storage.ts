import { CART_KEY, restoreCart, type CartLine } from "@/domain/cart";
import type { Product } from "@/domain/catalog";
let memory = "[]";
let memoryOnly = false;
const listeners = new Set<() => void>();
export function readSnapshot() {
  if (memoryOnly) return memory;
  try {
    return localStorage.getItem(CART_KEY) ?? "[]";
  } catch {
    return memory;
  }
}
export function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === CART_KEY || event.key === null) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}
export function save(lines: CartLine[]) {
  memory = JSON.stringify(lines);
  try {
    localStorage.setItem(CART_KEY, memory);
  } catch {
    // Reading may still work when storage writes exceed quota.
    memoryOnly = true;
  }
  listeners.forEach((listener) => listener());
}
export function parse(
  raw: string,
  products: readonly Product[],
  preserveUnknown: boolean,
) {
  try {
    return restoreCart(JSON.parse(raw), products, preserveUnknown);
  } catch {
    return [];
  }
}
