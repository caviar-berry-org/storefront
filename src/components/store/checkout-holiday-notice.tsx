"use client";
import { useEffect, useState } from "react";
import { showHolidayNotice } from "@/domain/checkout";
import { kyivDate } from "@/domain/inquiry";
import { useTranslator } from "@/i18n/client";

export function CheckoutHolidayNotice() {
  const t = useTranslator();
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    let timer: number | undefined;
    function refresh() {
      window.clearTimeout(timer);
      if (document.hidden) return;
      const now = new Date();
      setVisible(showHolidayNotice(kyivDate(now)));
      const hour = 3600000;
      timer = window.setTimeout(refresh, hour - (now.getTime() % hour));
    }
    refresh();
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("pageshow", refresh);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("pageshow", refresh);
    };
  }, []);
  return visible ? (
    <p className="checkout-holiday" role="note">
      {t("checkout.holidays")}
    </p>
  ) : null;
}
