import { googleMerchantFeed } from "@/lib/google-merchant-feed";
import { site } from "@/lib/metadata";
import { storefrontCaviar } from "@/lib/server/catalog/storefront";

export async function GET() {
  if (!site.production || site.url.origin !== "https://caviar.net.ua") {
    return new Response(null, { status: 404 });
  }

  const headers = {
    "Cache-Control": "no-store",
    "X-Robots-Tag": "noindex",
  };
  try {
    const products = await storefrontCaviar("ua");
    return new Response(googleMerchantFeed(site.url.origin, products), {
      headers: { ...headers, "Content-Type": "application/xml; charset=utf-8" },
    });
  } catch (error) {
    console.error("Merchant catalog feed failed", error);
    return new Response(null, { status: 503, headers });
  }
}
