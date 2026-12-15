import type { PromoSetView } from "../domain/promo-sets.ts";
export type Position = [
  pack: string,
  x: number,
  y: number,
  width: number,
  turn?: number,
];
export const layouts: Record<string, Position[]> = {
  christmas: [
    ["trout-200", 50, 65, 48],
    ["sterlet-50", 29.6, 84.5, 41],
    ["hybrid-50", 69.9, 85.5, 41, -13],
  ],
  "anti-stress": [
    ["trout-200", 28, 64.4, 44, 16],
    ["trout-200", 72, 64.4, 44],
    ["hybrid-100", 33, 85, 35.5],
    ["sterlet-50", 65, 86, 35],
  ],
  "big-boss": [
    ["trout-500", 27, 67, 46],
    ["trout-500", 73, 67, 46, 13],
    ["premium-100", 21.5, 82.4, 35],
    ["hybrid-100", 77.5, 81.7, 35.1],
    ["sterlet-50", 49.2, 88.3, 30.5],
  ],
  "good-company": [
    ["trout-500", 32.8, 50, 34, 17],
    ["trout-500", 67.2, 50, 34],
    ["trout-200", 23, 63, 26.5],
    ["trout-200", 50, 64, 26.5, 12],
    ["trout-200", 77, 63, 26.5],
    ["trout-200", 13.5, 75, 26.5],
    ["trout-200", 86.5, 75, 26.5],
    ["trout-100", 39.5, 77, 20.8, 19],
    ["trout-100", 60.5, 77, 20.8],
    ["trout-100", 27.7, 88.5, 21.6],
    ["trout-100", 72.3, 88.5, 21.6],
    ["trout-100", 50, 90, 21.6, 10],
  ],
};

export const overhead: Record<string, Position[]> = {
  christmas: [
    ["trout-200", 50, 29.5, 55],
    ["hybrid-50", 27, 74, 41],
    ["sterlet-50", 73, 74, 41],
  ],
  "anti-stress": [
    ["trout-200", 28, 27, 47],
    ["trout-200", 74, 41, 47, 10],
    ["hybrid-100", 27, 74, 42, -9],
    ["sterlet-50", 69, 82, 31],
  ],
  "big-boss": [
    ["trout-500", 69, 23, 42, 15],
    ["trout-500", 22.5, 31, 42],
    ["sterlet-50", 50, 53, 23.5],
    ["premium-100", 78, 76, 34, 11],
    ["hybrid-100", 23, 76, 34],
  ],
  "good-company": [
    ["trout-500", 31, 29.2, 34, -14],
    ["trout-500", 69, 29.2, 34],
    ["trout-200", 14, 57, 22],
    ["trout-200", 38, 59, 22, 12],
    ["trout-200", 62, 59, 22, -18],
    ["trout-200", 86, 57, 22],
    ["trout-200", 86, 82, 22, 9],
    ["trout-100", 11.5, 81, 16, 15],
    ["trout-100", 29.5, 83, 16],
    ["trout-100", 47.5, 83, 16, -9],
    ["trout-100", 65.5, 83, 15.5],
    ["trout-100", 50, 8.7, 15.5, 12],
  ],
};

export const promoServingPhotos = [
  "serving-0",
  "serving-11",
  "serving-13",
  "serving-18",
  "serving-19",
  "serving-2",
  "serving-8",
  "serving-9",
] as const;
export const promoServingPhotoWidths = {
  "serving-0": [137, 966],
  "serving-11": [137, 967],
  "serving-13": [131, 921],
  "serving-18": [137, 967],
  "serving-19": [206, 1450],
  "serving-2": [206, 1450],
  "serving-8": [137, 966],
  "serving-9": [137, 966],
} satisfies Record<
  (typeof promoServingPhotos)[number],
  readonly [number, number]
>;

const photos = new Set<string>(["profile", "top", ...promoServingPhotos]);

export function matchesProfile(set: PromoSetView) {
  const keys = set.gallery.map((photo) => photo.key);
  if (new Set(keys).size !== keys.length) return false;
  if (!set.profileId)
    return set.gallery.every(
      ({ key, src }) => key !== "profile" && key !== "top" && Boolean(src),
    );
  const matches = (layout: Position[] | undefined) =>
    Array.isArray(layout) &&
    layout.length === set.jars &&
    set.items.every(
      (item) =>
        layout.filter(([id]) => id === item.variantId).length ===
          item.quantity &&
        item.variantId === item.productId + "-" + item.weightGrams,
    );
  return (
    (set.profileId === "big-boss") === Boolean(set.gift) &&
    keys[0] === "profile" &&
    set.gallery.every(({ key, src }) =>
      src ? key !== "profile" && key !== "top" : photos.has(key),
    ) &&
    matches(layouts[set.profileId]) &&
    (!keys.includes("top") || matches(overhead[set.profileId]))
  );
}
