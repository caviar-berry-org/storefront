import { googleMerchantSets } from "@/lib/google-merchant-feed";
import { merchantResponse } from "@/lib/server/catalog/merchant-response";
import { merchantPromoCampaign } from "@/lib/server/catalog/promo-sets";

export async function GET() {
  return merchantResponse(async (origin) =>
    googleMerchantSets(origin, await merchantPromoCampaign()),
  );
}
