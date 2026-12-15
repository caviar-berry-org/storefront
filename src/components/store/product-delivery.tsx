"use client";
import { useStore } from "./store-provider";
import { Accordion } from "@/components/ui/accordion";
import { useTranslator } from "@/i18n/client";

export function ProductDelivery({
  heading,
  dispatchFromKyiv = false,
}: {
  heading: "h2" | "h3";
  dispatchFromKyiv?: boolean;
}) {
  const t = useTranslator();
  const { taxiEnabled } = useStore();
  return (
    <Accordion heading={heading} title={t("footer.link1")}>
      <div className="pp-delivery">
        <div>
          <b>{t("delivery.text2")}</b>
          <p>{t("delivery.paragraph1")}</p>
          {taxiEnabled && <p>{t("delivery.taxi")}</p>}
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
            {dispatchFromKyiv
              ? t("delivery.dispatchKyiv")
              : t("delivery.paragraph2")}
          </p>
        </div>
      </div>
    </Accordion>
  );
}
