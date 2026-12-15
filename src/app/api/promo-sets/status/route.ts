import { isLocale } from "@/i18n/routing";
import { cartCampaign } from "@/lib/server/catalog/promo-sets";

export async function GET(request: Request) {
  const locale = new URL(request.url).searchParams.get("locale") ?? undefined;
  if (!isLocale(locale)) return new Response(null, { status: 400 });
  const headers = { "Cache-Control": "no-store" };
  try {
    const campaign = await cartCampaign(locale, true);
    return Response.json(
      { now: Date.now(), campaign: campaign ?? null },
      { headers },
    );
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
