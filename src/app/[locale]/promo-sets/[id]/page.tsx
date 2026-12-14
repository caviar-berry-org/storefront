import { christmasCampaign } from "@/content/christmas-sets";
import { notFound } from "next/navigation";
import { FooterSection } from "@/components/sections/footer";
import { PromoCard } from "@/components/sections/promo-sets";
import { StorefrontBackLink } from "@/components/store/storefront-back-link";
import { ProfileClips } from "@/components/store/promo-profile";
import { PageVisit } from "@/components/ui/page-visit";
import { validCatalogId } from "@/domain/managed-catalog";
import { getTranslator } from "@/i18n";
import { isLocale } from "@/i18n/routing";
import { storefrontPromoSet } from "@/lib/server/catalog/promo-sets";
import s from "@/styles/storefront/christmas.module.css";

export default async function PromoPage({
  params,
}: PageProps<"/[locale]/promo-sets/[id]">) {
  const { locale, id } = await params;
  if (!isLocale(locale) || !validCatalogId(id)) notFound();
  const set = await storefrontPromoSet(locale, id);
  if (!set) notFound();
  const t = getTranslator(locale);
  return (
    <>
      <main
        id="main-content"
        className={s.page}
        data-winter={christmasCampaign.winterDecor || undefined}
      >
        <PageVisit />
        <ProfileClips />
        <StorefrontBackLink section={"promo-" + id}>
          {t("promoSet.back")}
        </StorefrontBackLink>
        <PromoCard set={set} locale={locale} detail />
      </main>
      <footer data-block="footer" data-variant="b">
        <div className="v-b">
          <FooterSection locale={locale} />
        </div>
      </footer>
    </>
  );
}
