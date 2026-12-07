import "server-only";
import { timingSafeEqual } from "node:crypto";

export function cronAuthorized(request: Request) {
  const secret = process.env.CRON_SECRET;
  const authorization = request.headers.get("authorization");
  return Boolean(
    secret &&
    secret.length >= 32 &&
    authorization &&
    authorization.length === secret.length + 7 &&
    timingSafeEqual(
      Buffer.from(authorization),
      Buffer.from(`Bearer ${secret}`),
    ),
  );
}
