import "server-only";
import { taxiErrors, taxiLine, type CheckoutInput } from "@/domain/checkout";
import { resolveDelivery } from "./nova-poshta";
import { taxiDeliveryEnabled } from "./taxi";

export async function resolveOrderDelivery(
  input: CheckoutInput,
  tx?: FirebaseFirestore.Transaction,
) {
  if (input.delivery !== "taxi") return resolveDelivery(input, tx);
  if (!taxiDeliveryEnabled() || Object.keys(taxiErrors(input)).length)
    return null;
  return {
    city: taxiLine(input.city),
    destination: [input.address, input.taxiDetails ?? ""]
      .map(taxiLine)
      .filter(Boolean)
      .join(", "),
  };
}
