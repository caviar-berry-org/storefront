import { randomUUID } from "node:crypto";
import {
  followupEnabled,
  recordDeliveryFailure,
} from "@/lib/server/checkout/delivery-incident";
import { cronAuthorized } from "@/lib/server/cron-auth";
import { DirectoryFailure } from "@/lib/server/delivery/directory-client";

export const maxDuration = 60;

export async function GET(request: Request) {
  if (!cronAuthorized(request)) return new Response(null, { status: 401 });
  return Response.json(
    { enabled: process.env.APP_ENV === "production" && followupEnabled() },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: Request) {
  if (!cronAuthorized(request)) return new Response(null, { status: 401 });
  if (process.env.APP_ENV !== "production" || !followupEnabled())
    return new Response(null, { status: 404 });

  const key = randomUUID();
  const incidentId = await recordDeliveryFailure(
    {
      control: true,
      key,
      locale: "ua",
      contact: {
        name: "Тестовий покупець",
        email: "np-test@example.invalid",
        phone: "+380000000000",
        city: "Тестове місто",
        address: "Тестове відділення",
        delivery: "branch",
        payment: "online",
        comment: "",
        consent: true,
      },
      items: [{ variantId: "test-pack", quantity: 1 }],
      totalMinor: 10000,
    },
    new DirectoryFailure("getCities", "timeout"),
    Date.now(),
  );
  return Response.json(
    { incidentId },
    {
      status: 202,
      headers: { "Cache-Control": "no-store" },
    },
  );
}
