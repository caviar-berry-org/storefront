import { kyivDay } from "./analytics-window.ts";
import type { OrderPack } from "./orders.ts";
import type { Sale } from "./sales-comparison.ts";
import type { Stock } from "./managed-catalog.ts";

export type PackStock = {
  id: string;
  product: string;
  name: string;
  weight: number;
  paused: boolean;
  stock: Stock;
};
type Movement = { day: string; sku: string; loose: number; sets: number };
export function stockMovements(
  rows: (Sale & { inventoryLines?: OrderPack[] })[],
) {
  const totals = new Map<string, Movement>();
  for (const row of rows) {
    if (row.inventoryState === "released" || row.inventoryState === "reserved")
      continue;
    if (row.inventoryState !== "consumed") return null;
    const day = kyivDay(row.paidAt);
    const loose = new Map<string, number>();
    const packs = new Map<string, number>();
    let mixed = false;
    for (const line of row.lines) {
      if (!Number.isSafeInteger(line.quantity) || line.quantity < 1)
        return null;
      if (line.kind === "promo-sets") {
        mixed = true;
        if (!Array.isArray(line.items) || !line.items.length) return null;
        for (const p of line.items) {
          if (!p || !Number.isSafeInteger(p.quantity) || p.quantity < 1)
            return null;
          packs.set(
            p.variantId,
            (packs.get(p.variantId) ?? 0) + p.quantity * line.quantity,
          );
        }
      } else {
        loose.set(
          line.variantId,
          (loose.get(line.variantId) ?? 0) + line.quantity,
        );
        packs.set(
          line.variantId,
          (packs.get(line.variantId) ?? 0) + line.quantity,
        );
      }
    }
    if (mixed || row.inventoryLines?.length) {
      if (
        !Array.isArray(row.inventoryLines) ||
        row.inventoryLines.some((p) => !p) ||
        row.inventoryLines.length !== packs.size ||
        new Set(row.inventoryLines.map((p) => p.variantId)).size !==
          packs.size ||
        row.inventoryLines.some((p) => packs.get(p.variantId) !== p.quantity)
      )
        return null;
    }
    for (const [sku, count] of packs) {
      if (!sku || !Number.isSafeInteger(count)) return null;
      const key = day + "/" + sku;
      const point = totals.get(key) ?? { day, sku, loose: 0, sets: 0 };
      point.loose += loose.get(sku) ?? 0;
      point.sets += count - (loose.get(sku) ?? 0);
      totals.set(key, point);
    }
  }
  return [...totals.values()];
}
export function speedRows(
  data: { days: string[]; packs: PackStock[]; moves: Movement[] },
  length: 7 | 14 | 30,
) {
  const byDay = new Map(data.moves.map((m) => [m.day + "/" + m.sku, m]));
  return data.packs
    .map((p) => {
      const days = data.days.slice(-length).map((day) => {
        const point = byDay.get(day + "/" + p.id);
        return { day, a: point?.loose ?? 0, b: point?.sets ?? 0 };
      });
      const units = days.reduce((n, p) => n + p.a + p.b, 0);
      const free =
        p.stock.quantity === null
          ? null
          : Math.max(0, p.stock.quantity - p.stock.reserved);
      const rate = units / length;
      const state =
        free === null
          ? "Немає обліку"
          : !free
            ? "Вичерпано"
            : p.paused
              ? "Продаж на паузі"
              : !rate
                ? "Без продажів"
                : null;
      return {
        ...p,
        free,
        days,
        units,
        rate,
        state,
        cover: state === null && free !== null ? free / rate : null,
      };
    })
    .sort(
      (a, b) =>
        (a.stock.batches[0]?.expiresOn ?? "9999").localeCompare(
          b.stock.batches[0]?.expiresOn ?? "9999",
        ) ||
        (a.cover ?? Infinity) - (b.cover ?? Infinity) ||
        b.units - a.units,
    );
}
