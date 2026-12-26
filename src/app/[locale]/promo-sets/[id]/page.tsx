import { SetPurchase } from "@/components/store/promo/set-purchase";
import { Winter } from "@/components/store/promo/winter";
import { notFound } from "next/navigation";
import {
  PromoDetailView,
  PromoGate,
} from "@/components/store/promo/promo-gate";
import { promoPositions } from "@/content/promo-profiles";
import { FooterSection } from "@/components/sections/footer";
import {
  SetBadge,
  SetMeasure,
  SetContents,
  SetPrices,
  SetNotify,
} from "@/components/sections/promo-sets";
import { StorefrontBackLink } from "@/components/store/storefront-back-link";
import { PromoProfile } from "@/components/store/promo-profile";
import { ProductDelivery } from "@/components/store/product-delivery";
import { PromoGallery } from "@/components/store/promo-gallery";
import { PromoClock } from "@/components/store/promo-period";
import { PageVisit } from "@/components/ui/page-visit";
import { validCatalogId } from "@/domain/managed-catalog";
import { getTranslator } from "@/i18n";
import { isLocale, localizedPath } from "@/i18n/routing";
import { pageMetadata } from "@/lib/metadata";
import {
  promoDetail,
  storefrontPromoSet,
} from "@/lib/server/catalog/promo-sets";
import s from "@/styles/storefront/christmas.module.css";
import d from "@/styles/storefront/promo-detail.module.css";

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/promo-sets/[id]">) {
  const { locale, id } = await params;
  if (!isLocale(locale) || !validCatalogId(id)) return {};
  const set = await storefrontPromoSet(locale, id);
  if (!set) return {};
  const t = getTranslator(locale);
  const title = set.name + " · " + t("promoSet.kind");
  const description = set.items
    .map(
      (i) =>
        i.name +
        " " +
        i.weightGrams +
        t("catalog.text5") +
        (i.quantity > 1 ? " × " + i.quantity : ""),
    )
    .join(", ");
  return {
    ...pageMetadata(locale, title, description, "/promo-sets/" + id),
    robots: { index: false, follow: false },
  };
}

export default async function PromoPage({
  params,
}: PageProps<"/[locale]/promo-sets/[id]">) {
  const { locale, id } = await params;
  if (!isLocale(locale) || !validCatalogId(id)) notFound();
  const detail = await promoDetail(locale, id);
  if (!detail) notFound();
  const { campaign, set, others, initial } = detail;
  const positions = promoPositions(set);
  const t = getTranslator(locale);
  return (
    <>
      <main
        id="main-content"
        className={s.page + " " + d.page}
        data-winter={campaign.winterDecor || undefined}
      >
        <PageVisit />
        <PromoDetailView
          variantId={set.variantId}
          version={set.version}
          priceMinor={set.priceMinor}
        />
        {campaign.winterDecor && (
          <>
            <Winter effect="field" />
            <Winter effect="lights" />
          </>
        )}
        <div className={d.nav}>
          <StorefrontBackLink section="promo-sets">
            {campaign.back[locale] || t("promoSet.backGeneric")}
          </StorefrontBackLink>
          <PromoClock initial={initial} />
          <p className={d.limited}>
            {campaign.winterDecor && <Winter effect="spark" />}
            {t("promoSet.limited")}
          </p>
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
              profile: positions?.profile ?? [],
              top: positions?.top ?? [],
            }}
            badge={<SetBadge detail set={set} locale={locale} />}
            soldOut={!set.stockQuantity}
          />
          <div className={s.info + " " + d.info}>
            <div className={d.summary}>
              <h1>{t("promoSet.title", { name: set.name })}</h1>
              <SetMeasure set={set} locale={locale} />
              {set.slogan && <p className={s.slogan}>{set.slogan}</p>}
              {!set.hasPackaging && campaign.ready[locale] && (
                <p className={s.ready}>{campaign.ready[locale]}</p>
              )}
              <SetContents set={set} locale={locale} detail />
              <SetPrices set={set} locale={locale} endsOn={campaign.endsOn} />
              {set.stockQuantity ? (
                <SetPurchase
                  detail
                  id={set.variantId}
                  version={set.version}
                  price={set.priceMinor}
                />
              ) : (
                <PromoGate id={set.variantId} version={set.version}>
                  <div className={d.notify}>
                    <SetNotify set={set} locale={locale} />
                  </div>
                </PromoGate>
              )}
            </div>
            <p className={d.limited}>
              {campaign.winterDecor && <Winter effect="spark" />}
              {t("promoSet.limited")}
            </p>
            <div className={"b-accs " + d.shipping}>
              <ProductDelivery heading="h2" dispatchFromKyiv />
            </div>
          </div>
        </article>
        {others.length > 0 && (
          <PromoGate exclude={set.variantId}>
            <section className={d.related}>
              <h2>{campaign.related[locale] || t("promoSet.otherGeneric")}</h2>
              <div>
                {others.map((row) => (
                  <PromoGate
                    key={row.id}
                    id={row.variantId}
                    version={row.version}
                  >
                    <a
                      href={localizedPath(locale, "/promo-sets/" + row.id)}
                      data-sold-out={!row.stockQuantity || undefined}
                    >
                      <div className={s.photo}>
                        <PromoProfile set={row} />
                      </div>
                      <h3>
                        {locale === "ua" ? "«" + row.name + "»" : row.name}
                      </h3>
                      <SetPrices set={row} locale={locale} />
                      {!row.stockQuantity && (
                        <small>{t("catalog.text2")}</small>
                      )}
                    </a>
                  </PromoGate>
                ))}
              </div>
            </section>
          </PromoGate>
        )}
      </main>
      <footer data-block="footer" data-variant="b">
        <div className="v-b">
          <FooterSection locale={locale} />
        </div>
      </footer>
    </>
  );
}
