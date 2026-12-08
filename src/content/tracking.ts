export const tracking = {
  /** Raise when the set of services changes: the banner then asks again. */
  consentVersion: 1,
  meta: { pixelId: "1117376064456436" },
} as const;

/**
 * Absent means off, so the pixel cannot reach production before the banner and
 * the offer's cookie clause. The commit that enables it changes the fallback to
 * "0", after which only an explicit "1" turns the pixel off.
 */
export const metaPixelDisabled =
  (process.env.NEXT_PUBLIC_META_PIXEL_DISABLED ?? "1") === "1";
