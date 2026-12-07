import { monoInvoiceLifetimeMs, unpaidReason } from "@/domain/unpaid-orders";
import { ordersCopy } from "@/i18n/orders-staff-uk";

export function paymentFailureText(
  providerStatus: string | undefined,
  failureCode: string | undefined,
) {
  return ordersCopy.failureReasons[
    unpaidReason(providerStatus, failureCode)
  ].replace("{minutes}", String(monoInvoiceLifetimeMs / 60_000));
}
