"use client";
import { Accordion } from "@/components/ui/accordion";
import { useTranslator } from "@/i18n/client";

export function ProductDelivery({
  heading,
  taxiFromKyiv = false,
}: {
  heading: "h2" | "h3";
  taxiFromKyiv?: boolean;
}) {
  const t = useTranslator();
  return (
    <Accordion heading={heading} title={t("footer.link1")}>
      <div className="pp-delivery">
        <div>
          <b>{t("delivery.text2")}</b>
          <p>{t("delivery.paragraph1")}</p>
          {taxiFromKyiv && <p>{t("delivery.taxi")}</p>}
        </div>
        <div>
          <b>{t("delivery.text3")}</b>
          <ul>
            <li>{t("delivery.text4")}</li>
            <li>{t("delivery.paymentWallets")}</li>
            <li>{t("delivery.text5")}</li>
          </ul>
        </div>
        <div>
          <b>{t("delivery.text6")}</b>
          <p>
            {taxiFromKyiv
              ? t("delivery.dispatchKyiv")
              : t("delivery.paragraph2")}
          </p>
        </div>
      </div>
    </Accordion>
  );
}
