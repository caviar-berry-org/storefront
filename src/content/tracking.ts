export const tracking = {
  /** Raise when the set of services changes: the banner then asks again. */
  consentVersion: 3,
  google: {
    measurementId: "G-HT31W7E11T",
    origin: "https://caviar.net.ua",
  },
  meta: { pixelId: "1117376064456436" },
} as const;

export const metaPixelDisabled =
  (process.env.NEXT_PUBLIC_META_PIXEL_DISABLED ?? "0") === "1";
