import "server-only";
import { setTimeout as delay } from "node:timers/promises";

export type DirectoryMethod =
  "getCities" | "getWarehouses" | "getStreet" | "searchSettlements";
export type CarrierRow = Record<string, unknown>;
export type DeliveryBudget = {
  signal: AbortSignal;
  expiresAt: number;
  retried: boolean;
};
export class DirectoryFailure extends Error {
  constructor(
    readonly method: DirectoryMethod | "cache",
    readonly reason: string,
    readonly retried = false,
    readonly providerStatus?: number,
    readonly providerCode?: string,
    readonly firestoreCode?: number,
  ) {
    super(`Nova Poshta: ${reason}`);
  }
}

export async function readDirectory(
  method: DirectoryMethod,
  properties: Record<string, string>,
  mode: "search" | "region" | "supplement" | DeliveryBudget = "search",
): Promise<CarrierRow[]> {
  const key = process.env.NOVA_POSHTA_API_KEY;
  if (!key) throw new DirectoryFailure(method, "configuration");
  const budget = typeof mode === "object" ? mode : undefined;
  const timeout = budget ? 1200 : mode === "search" ? 8000 : 2500;
  for (let attempt = 0; ; attempt++) {
    if (budget?.signal.aborted)
      throw new DirectoryFailure(method, "deadline", budget.retried);
    const timer = AbortSignal.timeout(timeout);
    const signal = budget ? AbortSignal.any([timer, budget.signal]) : timer;
    let reason: string;
    let providerStatus: number | undefined;
    let providerCode: string | undefined;
    let retryAfter = 0;
    let transient = false;
    try {
      const response = await fetch("https://api.novaposhta.ua/v2.0/json/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          apiKey: key,
          modelName: "Address",
          calledMethod: method,
          methodProperties: properties,
        }),
        cache: "no-store",
        signal,
      });
      providerStatus = response.status;
      if (!response.ok) {
        reason = `http_${response.status}`;
        transient = [429, 500, 502, 503, 504].includes(response.status);
        const after = response.headers.get("retry-after");
        if (after)
          retryAfter = /^\d+$/.test(after)
            ? Number(after) * 1000
            : Math.max(0, Date.parse(after) - Date.now()) || 0;
      } else {
        const result = await response.json();
        if (
          result?.success === true &&
          Array.isArray(result.data) &&
          result.data.every(
            (row: unknown) =>
              !!row && typeof row === "object" && !Array.isArray(row),
          )
        )
          return result.data;
        const codes: unknown[] = Array.isArray(result?.errorCodes)
          ? result.errorCodes
          : [];
        transient = codes.includes("20000401501");
        providerCode = transient
          ? "20000401501"
          : codes.find(
              (code): code is string =>
                typeof code === "string" && /^\d{5,12}$/.test(code),
            );
        reason = transient ? "carrier_limit" : "provider_response";
      }
    } catch (error) {
      if (
        signal.aborted ||
        (error instanceof Error && error.name === "TimeoutError")
      )
        reason = "timeout";
      else if (error instanceof TypeError) reason = "network";
      else reason = "invalid_response";
      transient = reason === "timeout" || reason === "network";
    }
    const pause = Math.max(
      retryAfter,
      budget ? 100 + Math.floor(Math.random() * 150) : 600 * (attempt + 1),
    );
    const retry = budget
      ? transient &&
        !budget.retried &&
        Date.now() + pause + 100 < budget.expiresAt
      : mode === "search" &&
        attempt < 2 &&
        (reason === "http_429" || reason === "carrier_limit") &&
        pause <= 2000;
    if (!retry)
      throw new DirectoryFailure(
        method,
        reason,
        budget?.retried ?? attempt > 0,
        providerStatus,
        providerCode,
      );
    if (budget) budget.retried = true;
    try {
      await delay(pause, undefined, { signal: budget?.signal });
    } catch {
      throw new DirectoryFailure(
        method,
        "deadline",
        budget?.retried ?? attempt > 0,
        providerStatus,
        providerCode,
      );
    }
  }
}
