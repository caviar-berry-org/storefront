import { notFound } from "next/navigation";
import { christmasCampaign as campaign } from "@/content/christmas-sets";
import { layouts, overhead } from "@/content/promo-profiles";
import { FooterSection } from "@/components/sections/footer";
import {
  SetMeasure,
  SetContents,
  SetPrices,
  SetNotify,
} from "@/components/sections/promo-sets";
import { StorefrontBackLink } from "@/components/store/storefront-back-link";
import { PromoProfile, ProfileClips } from "@/components/store/promo-profile";
import { PromoGallery } from "@/components/store/promo-gallery";
import { PromoClock, PromoPanel } from "@/components/store/promo-period";
import { PageVisit } from "@/components/ui/page-visit";
import { validCatalogId } from "@/domain/managed-catalog";
import { getTranslator } from "@/i18n";
import { isLocale, localizedPath } from "@/i18n/routing";
import { formatMoney } from "@/lib/format-money";
import { promoDetail } from "@/lib/server/catalog/promo-sets";
import s from "@/styles/storefront/christmas.module.css";
import d from "@/styles/storefront/promo-detail.module.css";

export default async function PromoPage({
  params,
}: PageProps<"/[locale]/promo-sets/[id]">) {
  const { locale, id } = await params;
  if (!isLocale(locale) || !validCatalogId(id)) notFound();
  const detail = await promoDetail(locale, id);
  if (!detail) notFound();
  const { set, others, deadline, initial } = detail;
  const t = getTranslator(locale);
  return (
    <>
      <main
        id="main-content"
        className={s.page + " " + d.page}
        data-winter={campaign.winterDecor || undefined}
      >
        <PageVisit />
        <ProfileClips />
        <div className={d.nav}>
          <StorefrontBackLink section={"promo-" + id}>
            {t("promoSet.back")}
          </StorefrontBackLink>
          <PromoClock deadline={deadline} initial={initial} />
          <p className={d.limited}>{t("promoSet.limited")}</p>
        </div>
        <article
          className={s.details + " " + d.details}
          data-set={set.id}
          data-sold-out={set.stockQuantity === 0 || undefined}
        >
          <PromoGallery
            key={set.id}
            data={{
              photos: set.gallery,
              ids: set.items.map((item) => item.variantId),
              profile: layouts[set.profileId]!,
              top: overhead[set.profileId]!,
            }}
            badge={
              <span className={s.badge}>
                −{formatMoney(set.savingMinor, locale)}
              </span>
            }
          />
          <div className={s.info + " " + d.info}>
            <span className={d.kind}>{t("promoSet.kind")}</span>
            <h1>{set.name}</h1>
            <SetMeasure set={set} locale={locale} />
            <p className={s.ready}>{t("promoSet.ready")}</p>
            <SetContents set={set} locale={locale} />
            <p className={d.limited}>{t("promoSet.limited")}</p>
            <PromoPanel>
              <SetPrices set={set} locale={locale} detail />
              <SetNotify set={set} locale={locale} />
            </PromoPanel>
            <details className={d.shipping}>
              <summary>{t("promoSet.delivery")}</summary>
              <p>{t("delivery.paragraph1")}</p>
              {campaign.holidayNotice && <p>{t("promoSet.holidays")}</p>}
              <p>{t("promoSet.payment")}</p>
            </details>
          </div>
        </article>
        {others.length > 0 && (
          <section className={d.related}>
            <h2>{t("promoSet.other")}</h2>
            <div>
              {others.map((row) => (
                <a
                  key={row.id}
                  href={localizedPath(locale, "/promo-sets/" + row.id)}
                  data-sold-out={!row.stockQuantity || undefined}
                >
                  <div className={s.photo}>
                    <PromoProfile set={row} />
                  </div>
                  <h3>{locale === "ua" ? "«" + row.name + "»" : row.name}</h3>
                  <SetPrices set={row} locale={locale} />
                  {!row.stockQuantity && <small>{t("catalog.text2")}</small>}
                </a>
              ))}
            </div>
          </section>
        )}
      </main>
      <footer data-block="footer" data-variant="b">
        <div className="v-b">
          <FooterSection locale={locale} />
        </div>
      </footer>
      <div className={d.spacer} aria-hidden="true" />
    </>
  );
}
