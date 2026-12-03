import bundledCatalogMedia from "../content/bundled-catalog-media.json" with { type: "json" };

export function bundledCatalogSource(src: string) {
  const id =
    /^https:\/\/res\.cloudinary\.com\/[a-z0-9-]+\/image\/upload\/v\d+\/catalog\/([a-f0-9]{64})\.webp(?:#\d{1,4}x\d{1,4})?$/.exec(
      src,
    )?.[1];
  return id
    ? (bundledCatalogMedia[id as keyof typeof bundledCatalogMedia] ?? src)
    : src;
}
