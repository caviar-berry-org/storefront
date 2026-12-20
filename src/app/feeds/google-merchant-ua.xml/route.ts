import { googleMerchantFeed } from "@/lib/google-merchant-feed";
import { merchantResponse } from "@/lib/server/catalog/merchant-response";
import { storefrontCaviar } from "@/lib/server/catalog/storefront";

export async function GET() {
  return merchantResponse(async (origin) =>
    googleMerchantFeed(origin, await storefrontCaviar("ua")),
  );
}
