import "server-only";
import { site } from "@/lib/metadata";

export async function merchantResponse(
  render: (origin: string) => Promise<string>,
) {
  if (!site.production || site.url.origin !== "https://caviar.net.ua") {
    return new Response(null, { status: 404 });
  }
  const headers = {
    "Cache-Control": "no-store",
    "X-Robots-Tag": "noindex",
  };
  try {
    return new Response(await render(site.url.origin), {
      headers: { ...headers, "Content-Type": "application/xml; charset=utf-8" },
    });
  } catch {
    console.error("Merchant catalog feed failed");
    return new Response(null, { status: 503, headers });
  }
}
