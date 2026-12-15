import type { Locale } from "@/i18n/routing";
import { formatMoney } from "@/lib/format-money";
export function AnimatedAmount({
  amount,
  locale,
}: {
  amount: number;
  locale: Locale;
}) {
  return (
    <span
      key={amount}
      className="inline-block tabular-nums motion-safe:animate-[cart-value-in_220ms_ease-out]"
    >
      {formatMoney(amount, locale)}
    </span>
  );
}
