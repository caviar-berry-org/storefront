import { staffSettings } from "@/lib/server/staff-session";

const helpers = new Set([
  "handler",
  "handler.js",
  "experiments.js",
  "iframe",
  "iframe.js",
]);

async function proxyHelper(request: Request) {
  const settings = staffSettings();
  const url = new URL(request.url);
  const file = url.pathname.split("/").at(-1)!;
  const headers = new Headers({ "Cache-Control": "private, no-store" });
  const failure = (status: number) => new Response(null, { status, headers });
  if (
    !settings?.redirectOrigin ||
    request.headers.get("host") !== new URL(settings.redirectOrigin).host ||
    !helpers.has(file) ||
    url.searchParams
      .getAll("apiKey")
      .some((key) => key !== settings.web.apiKey) ||
    url.searchParams
      .getAll("redirectUrl")
      .some((target) => target !== `${settings.redirectOrigin}/sign-in`)
  )
    return failure(404);

  const upstream = new URL(
    `https://${settings.web.authDomain}/__/auth/${file}`,
  );
  upstream.search = url.search;
  const options: RequestInit = {
    method: request.method,
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  };
  if (request.method === "POST") {
    if (file !== "handler") return failure(405);
    const type = request.headers.get("content-type")?.split(";")[0];
    if (type !== "application/x-www-form-urlencoded") return failure(415);
    const size = Number(request.headers.get("content-length"));
    if (!size || size > 65536) return failure(413);
    options.headers = { "Content-Type": type };
    options.body = await request.arrayBuffer();
  }
  try {
    const response = await fetch(upstream, options);
    if (!response.ok) return failure(502);
    for (const key of ["content-type", "content-security-policy"]) {
      const value = response.headers.get(key);
      if (value) headers.set(key, value);
    }
    return new Response(response.body, { headers });
  } catch {
    return failure(502);
  }
}

export { proxyHelper as GET, proxyHelper as POST };
