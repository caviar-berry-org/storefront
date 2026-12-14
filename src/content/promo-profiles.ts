import type { PromoSetView } from "../domain/promo-sets.ts";
export type Position = [
  pack: string,
  x: number,
  foot: number,
  width: number,
  turn?: number,
];
export const layouts: Record<string, Position[]> = {
  christmas: [
    ["trout-200", 50, 65, 48],
    ["sterlet-50", 29, 84.5, 41],
    ["hybrid-50", 70, 85.5, 41],
  ],
  "anti-stress": [
    ["trout-200", 28, 64.4, 44],
    ["trout-200", 72, 64.4, 44],
    ["hybrid-100", 32, 85, 35.5],
    ["sterlet-50", 68, 86, 35],
  ],
  "big-boss": [
    ["trout-500", 27, 67, 46],
    ["trout-500", 73, 67, 46],
    ["premium-100", 20.5, 82.4, 35],
    ["hybrid-100", 79.5, 81.7, 35.1],
    ["sterlet-50", 50, 87.8, 30.5],
  ],
  "good-company": [
    ["trout-500", 32.8, 50, 34],
    ["trout-500", 67.2, 50, 34, 19],
    ["trout-200", 23, 63, 26.5, -13],
    ["trout-200", 50, 64, 26.5],
    ["trout-200", 77, 63, 26.5],
    ["trout-200", 13.5, 75, 26.5],
    ["trout-200", 86.5, 75, 26.5, 27],
    ["trout-100", 39.5, 77, 20.8],
    ["trout-100", 60.5, 77, 20.8],
    ["trout-100", 27.7, 88.5, 21.6, 15],
    ["trout-100", 72.3, 88.5, 21.6],
    ["trout-100", 50, 90, 21.6],
  ],
};

export function matchesProfile(set: PromoSetView) {
  const layout = layouts[set.profileId];
  return (
    Array.isArray(layout) &&
    layout.length === set.jars &&
    set.items.every(
      (item) =>
        layout.filter(([id]) => item.variantId === id).length ===
          item.quantity &&
        item.variantId === item.productId + "-" + item.weightGrams,
    ) &&
    set.gallery[0]?.key === "profile"
  );
}
