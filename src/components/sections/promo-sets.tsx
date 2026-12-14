import { christmasCampaign as campaign } from "@/content/christmas-sets";
import { Action } from "@/components/store/action";
import { getTranslator } from "@/i18n";
import { localizedPath, type Locale } from "@/i18n/routing";
import { formatMoney } from "@/lib/format-money";
import { storefrontPromoSets } from "@/lib/server/catalog/promo-sets";
import { PromoProfile, ProfileClips } from "@/components/store/promo-profile";
import type { PromoSetView } from "@/domain/promo-sets";
import s from "@/styles/storefront/christmas.module.css";

type SetProps = { set: PromoSetView; locale: Locale };
const dateLabel = (day: string) => day.split("-").reverse().join(".");

export function PromoCard({
  set,
  locale,
  detail = false,
}: SetProps & { detail?: boolean }) {
  const t = getTranslator(locale);
  const href = localizedPath(locale, "/promo-sets/" + set.id);
  const jarWord = new Intl.PluralRules(locale === "ua" ? "uk" : "en").select(
    set.jars,
  );
  const weight = new Intl.NumberFormat(locale === "ua" ? "uk" : "en", {
    style: "unit",
    unit: set.weightGrams >= 1000 ? "kilogram" : "gram",
    unitDisplay: "short",
  }).format(set.weightGrams >= 1000 ? set.weightGrams / 1000 : set.weightGrams);
  const photo = (
    <>
      <PromoProfile set={set} detail={detail} />
      <span className={s.badge}>−{formatMoney(set.savingMinor, locale)}</span>
    </>
  );
  const name = locale === "ua" ? "«" + set.name + "»" : set.name;
  return (
    <article
      className={detail ? s.details : s.card}
      data-set={set.id}
      data-sold-out={set.stockQuantity === 0 || undefined}
      id={detail ? undefined : "promo-" + set.id}
    >
      {detail ? (
        <div className={s.photo}>{photo}</div>
      ) : (
        <a className={s.photo} href={href} aria-label={set.name}>
          {photo}
        </a>
      )}
      <div className={s.info}>
        {detail ? (
          <h1>{name}</h1>
        ) : (
          <h3>
            <a href={href}>{name}</a>
          </h3>
        )}
        <div className={s.measure}>
          {set.jars}{" "}
          {t(
            jarWord === "one"
              ? "promoSet.jar"
              : jarWord === "few"
                ? "promoSet.few"
                : "promoSet.many",
          )}
          <i />
          {t("promoSet.weight", { weight })}
        </div>
        <div className={s.contents}>
          {set.items.map((item, i) => (
            <a
              key={item.variantId}
              className={s.pack}
              data-item={i}
              href={localizedPath(
                locale,
                "/products/" + item.slug + "?variant=" + item.variantId,
              )}
              target="_blank"
              rel="noopener noreferrer"
            >
              <span>
                {campaign.labels[
                  item.productId as keyof typeof campaign.labels
                ]?.[locale] ?? item.name}
                <svg viewBox="0 0 28 10" aria-hidden="true">
                  <path
                    d="M.5 5H27M22 .9L27 5L22 9.1"
                    stroke="currentColor"
                    strokeWidth="1.2"
                    fill="none"
                  />
                </svg>
              </span>
              <span>
                {item.weightGrams}
                {t("catalog.text5")}
                {item.quantity > 1 ? " × " + item.quantity : ""}
              </span>
            </a>
          ))}
          {set.gift && <p className={s.gift}>{set.gift}</p>}
        </div>
        {detail && <p className={s.ready}>{t("promoSet.ready")}</p>}
        <div className={s.prices}>
          <del>{formatMoney(set.regularPriceMinor, locale)}</del>
          <strong>{formatMoney(set.priceMinor, locale)}</strong>
          {detail && (
            <time dateTime={campaign.endsOn}>
              {t("promoSet.until", { end: dateLabel(campaign.endsOn) })}
            </time>
          )}
        </div>
        <div className={s.actions}>
          {!set.stockQuantity && (
            <div className={s.sold}>
              <span>{t("catalog.text2")}</span>
              <Action
                action="notify"
                value={"promo-sets/" + set.id}
                targetLabel={name}
                className={s.notify}
              >
                {t("promoSet.notify")}
              </Action>
            </div>
          )}
          {!detail && (
            <a className={s.more} href={href}>
              {t("promoSet.details")}
            </a>
          )}
        </div>
      </div>
    </article>
  );
}

export async function PromoSection({ locale }: { locale: Locale }) {
  const sets = await storefrontPromoSets(locale);
  if (!sets.length) return null;
  const t = getTranslator(locale);
  const { before, accent, after } = campaign.title[locale];
  return (
    <section
      className={s.campaign}
      id="promo-sets"
      data-block="promo-sets"
      data-winter={campaign.winterDecor || undefined}
      data-tone="dark"
    >
      <ProfileClips />
      <div className={s.wrap}>
        <div className={s.intro}>
          <div>
            <h2>
              {before}
              {accent && (
                <>
                  {before && " "}
                  <em>{accent}</em>
                </>
              )}
              {after && (
                <>
                  {(before || accent) && " "}
                  {after}
                </>
              )}
            </h2>
            <div className={s.note}>
              <svg
                aria-hidden="true"
                viewBox="0 0 94 66"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path d="M43 29C35 15 16 1 10 11C5 21 3 29 13 33C23 36 34 36 43 33M50 29C58 14 78 0 83 11C86 17 91 25 83 30C75 35 59 36 50 33M44 28Q47 26 50 29L50 35Q47 38 43 35ZM43 33C35 35 30 54 4 53L13 51L10 45C27 49 28 37 43 33ZM49 34C59 46 55 57 80 59L76 54L84 52C62 52 65 38 49 34Z" />
              </svg>
              {campaign.packaging[locale]}
            </div>
          </div>
          <p>
            <b>{t("promoSet.limited")}</b>
            {t("promoSet.period", {
              start: dateLabel(campaign.startsOn),
              end: dateLabel(campaign.endsOn),
            })}
          </p>
        </div>
        <div className={s.grid}>
          {sets.map((set) => (
            <PromoCard key={set.id} set={set} locale={locale} />
          ))}
        </div>
      </div>
    </section>
  );
}
