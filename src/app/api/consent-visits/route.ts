import { tracking } from "@/content/tracking";
import { validVisit } from "@/domain/consent-visits";
import { site } from "@/lib/metadata";
import {
  formGuard,
  formTranslator,
  readFormRequest,
} from "@/lib/server/form-request";
import { recordConsentVisit } from "@/lib/server/consent-visits";

export async function POST(request: Request) {
  if (
    !site.production ||
    site.url.origin !== tracking.google.origin ||
    request.headers.get("origin") !== site.url.origin
  )
    return new Response(null, { status: 403 });
  const blocked = formGuard(
    request,
    formTranslator(request),
    "consent-visits",
    { limit: 60, windowMs: 60000 },
  );
  if (blocked) return blocked;
  const body = await readFormRequest(request);
  if ("status" in body || !validVisit(body.data))
    return new Response(null, { status: 400 });
  try {
    await recordConsentVisit(body.data);
    return new Response(null, { status: 204 });
  } catch {
    return new Response(null, { status: 503 });
  }
}
