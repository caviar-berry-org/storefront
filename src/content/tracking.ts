export const tracking = {
  /** Raise when the set of services changes: the banner then asks again. */
  consentVersion: 1,
  meta: { pixelId: "1117376064456436" },
} as const;

export const metaPixelDisabled =
  (process.env.NEXT_PUBLIC_META_PIXEL_DISABLED ?? "0") === "1";
