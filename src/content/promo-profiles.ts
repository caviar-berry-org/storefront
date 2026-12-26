import type { PromoSetView } from "../domain/promo-sets.ts";
export type Position = [
  pack: string,
  x: number,
  y: number,
  width: number,
  turn?: number,
];
export const layouts: Record<string, Position[]> = {
  "new-year-small": [
    ["trout-100", 50, 65, 45],
    ["premium-50", 30, 85, 40],
    ["hybrid-50", 69, 86, 41, -13],
  ],
  "new-year-medium": [
    ["trout-200", 50, 62, 49],
    ["hybrid-100", 29.5, 85, 43],
    ["premium-100", 70.5, 85, 43],
  ],
  "new-year-large": [
    ["trout-200", 31, 56, 37, 12],
    ["trout-200", 69, 56, 37],
    ["hybrid-100", 17, 76, 33],
    ["premium-100", 83, 76, 33],
    ["premium-100", 34, 92, 33],
    ["hybrid-100", 66, 92, 33],
  ],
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
  "new-year-small": [
    ["trout-100", 50, 29, 51],
    ["premium-50", 27, 74, 43, -9],
    ["hybrid-50", 73, 74, 43],
  ],
  "new-year-medium": [
    ["trout-200", 50, 28, 52],
    ["hybrid-100", 26, 74, 45, -12],
    ["premium-100", 74, 74, 45],
  ],
  "new-year-large": [
    ["trout-200", 31, 19, 35],
    ["trout-200", 69, 19, 35, 14],
    ["hybrid-100", 17, 51, 31, -12],
    ["premium-100", 83, 51, 31],
    ["premium-100", 34, 80, 31, 11],
    ["hybrid-100", 66, 80, 31],
  ],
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

type Composition = {
  profileId?: string;
  items: { variantId: string; quantity: number }[];
};

export function reviewedProfile({ profileId, items }: Composition) {
  if (!profileId) return;
  const count = items.reduce((sum, item) => sum + item.quantity, 0);
  const matches = (layout: Position[] | undefined) =>
    Array.isArray(layout) &&
    layout.length === count &&
    items.every(
      (item) =>
        layout.filter(([id]) => id === item.variantId).length === item.quantity,
    );
  const candidates = profileId === "auto" ? Object.keys(layouts) : [profileId];
  return candidates.find(
    (key) => matches(layouts[key]) && matches(overhead[key]),
  );
}

const jarSizes = new Map([
  ["trout-500", 1.35],
  ["trout-200", 1.2],
  ["trout-100", 1.04],
  ["premium-100", 1],
  ["hybrid-100", 1],
  ["sterlet-100", 1],
  ["premium-50", 0.94],
  ["sterlet-50", 0.9],
  ["hybrid-50", 0.9],
]);
const rowCounts = [
  [1],
  [2],
  [1, 2],
  [2, 2],
  [2, 3],
  [3, 3],
  [2, 3, 2],
  [2, 3, 3],
  [3, 3, 3],
  [3, 4, 3],
  [3, 4, 4],
  [4, 4, 4],
];
export const maxProfileJars = rowCounts.length;

export function hasProfilePhoto(id: string) {
  return jarSizes.has(id);
}

function positionRows(rows: string[][], overhead: boolean): Position[] {
  const size = (id: string) => jarSizes.get(id)!;
  const gap = overhead ? 0.06 : 0;
  const widths = rows.map(
    (row) =>
      row.reduce((sum, id) => sum + size(id), 0) + (row.length - 1) * gap,
  );
  const heights = rows.map(
    (row) => Math.max(...row.map(size)) * (overhead ? 1 : 1.2),
  );
  const steps = heights.map((h, i) =>
    i === 0
      ? h
      : h + gap - (overhead ? 0 : 0.35 * Math.min(h, heights[i - 1]!)),
  );
  const height = steps.reduce((sum, step) => sum + step, 0);
  const scale = Math.min(
    96 / Math.max(...widths),
    94 / height,
    66 / Math.max(...heights),
  );
  let foot = 50 - (height * scale) / 2;
  let index = 0;
  return rows.flatMap((row, i) => {
    foot += steps[i]! * scale;
    let left = 50 - (widths[i]! * scale) / 2;
    return row.map((id): Position => {
      const width = size(id) * scale;
      const x = left + width / 2;
      left += width + gap * scale;
      if (!overhead) return [id, x, foot, width];
      return [
        id,
        x,
        foot - (heights[i]! * scale) / 2,
        width,
        index++ % 2 ? 10 : undefined,
      ];
    });
  });
}

function arrange(items: Composition["items"]) {
  if (
    !items.length ||
    items.some(
      (i) =>
        !hasProfilePhoto(i.variantId) ||
        !Number.isInteger(i.quantity) ||
        i.quantity < 1,
    ) ||
    items.reduce((sum, i) => sum + i.quantity, 0) > maxProfileJars
  )
    return;
  const jars = items
    .flatMap((i) => Array<string>(i.quantity).fill(i.variantId))
    .sort((a, b) => jarSizes.get(b)! - jarSizes.get(a)!);
  const rows = rowCounts[jars.length - 1]!.map((count) => {
    const row = jars.splice(0, count);
    if (count >= 3) [row[0], row[1]] = [row[1]!, row[0]!];
    return row;
  });
  return { profile: positionRows(rows, false), top: positionRows(rows, true) };
}

export function promoPositions(set: Composition) {
  const key = reviewedProfile(set);
  if (key) return { profile: layouts[key]!, top: overhead[key]! };
  if (set.profileId === "auto") return arrange(set.items);
}

export function matchesProfile(set: PromoSetView) {
  const keys = set.gallery.map((photo) => photo.key);
  if (new Set(keys).size !== keys.length) return false;
  if (!set.profileId)
    return set.gallery.every(
      ({ key, src }) => key !== "profile" && key !== "top" && Boolean(src),
    );
  return (
    keys[0] === "profile" &&
    set.gallery.every(({ key, src }) =>
      src ? key !== "profile" && key !== "top" : photos.has(key),
    ) &&
    set.items.every((i) => i.variantId === i.productId + "-" + i.weightGrams) &&
    Boolean(promoPositions(set))
  );
}
