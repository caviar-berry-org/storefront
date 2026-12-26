import { RestockNote } from "@/components/store/restock-note";
import { CardPurchase } from "@/components/store/promo/card-purchase";
import type { PromoCampaign, PromoCopy } from "@/domain/promo-campaign";
import { PromoGate } from "@/components/store/promo/promo-gate";
import { PromoContents } from "@/components/store/promo-contents";
import { Winter } from "@/components/store/promo/winter";
import { Arrow } from "@/components/ui/arrow";
import { ui } from "@/components/ui/styles";
import { Action } from "@/components/store/action";
import { getTranslator } from "@/i18n";
import { localizedPath, type Locale } from "@/i18n/routing";
import { formatMoney } from "@/lib/format-money";
import { PromoEntrance } from "@/components/store/promo/entrance";
import { storefrontPromoCampaign } from "@/lib/server/catalog/promo-sets";
import { PromoProfile } from "@/components/store/promo-profile";
import type { PromoSetView } from "@/domain/promo-sets";
import s from "@/styles/storefront/christmas.module.css";

type SetProps = { set: PromoSetView; locale: Locale };
const setPackLabels: Record<string, PromoCopy> = {
  sterlet: { ua: "Стерлядь", en: "Sterlet" },
  hybrid: { ua: "Гібрид білуги", en: "Beluga hybrid" },
  premium: { ua: "Premium", en: "Premium" },
  trout: { ua: "Форель", en: "Trout" },
};
const dateLabel = (day: string) => day.split("-").reverse().join(".");

export function SetMeasure({ set, locale }: SetProps) {
  const t = getTranslator(locale);
  const jarWord = new Intl.PluralRules(locale === "ua" ? "uk" : "en").select(
    set.jars,
  );
  const weight = new Intl.NumberFormat(locale === "ua" ? "uk" : "en", {
    style: "unit",
    unit: set.weightGrams >= 1000 ? "kilogram" : "gram",
    unitDisplay: "short",
  }).format(set.weightGrams >= 1000 ? set.weightGrams / 1000 : set.weightGrams);
  return (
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
      <b>{t("promoSet.weight", { weight })}</b>
    </div>
  );
}
function SetExtras({ set, locale, detail }: SetProps & { detail?: boolean }) {
  const t = getTranslator(locale);
  if (!set.extras.length) return null;
  if (detail)
    return (
      <ul className={s.extraList}>
        {set.extras.map((extra, i) => (
          <li key={i}>{extra}</li>
        ))}
      </ul>
    );
  const featured =
    set.featuredExtra === undefined ? undefined : set.extras[set.featuredExtra];
  const more = set.extras.length > (featured ? 1 : 0);
  return (
    <div className={s.gift}>
      {more && (
        <a
          className={s.extraLink}
          href={localizedPath(locale, "/promo-sets/" + set.id)}
          aria-label={t("promoSet.contents", { name: set.name })}
        >
          <svg
            width="23"
            height="12"
            viewBox="0 0 23 12"
            fill="currentColor"
            aria-hidden="true"
          >
            <circle cx="3" cy="6" r="1.35" />
            <path opacity=".7" d="M11.5 2.7 14.3 6l-2.8 3.3L8.7 6z" />
            <circle cx="20" cy="6" r="1.35" opacity=".38" />
          </svg>
        </a>
      )}
      {featured && <span>{featured}</span>}
    </div>
  );
}

export function SetContents({
  set,
  locale,
  detail,
}: SetProps & { detail?: boolean }) {
  const t = getTranslator(locale);
  return (
    <PromoContents>
      {set.items.map((item, i) => (
        <a
          key={item.variantId}
          className={s.pack}
          data-item={i}
          href={localizedPath(
            locale,
            "/products/" + item.slug + "?variant=" + item.variantId,
          )}
        >
          <span>
            {setPackLabels[item.productId]?.[locale] ?? item.name}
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
      <SetExtras set={set} locale={locale} detail={detail} />
    </PromoContents>
  );
}
export function SetPrices({
  set,
  locale,
  endsOn,
}: SetProps & { endsOn?: string }) {
  const t = getTranslator(locale);
  return (
    <div className={s.prices}>
      <del>{formatMoney(set.regularPriceMinor, locale)}</del>
      <strong>{formatMoney(set.priceMinor, locale)}</strong>
      {endsOn && (
        <time dateTime={endsOn}>
          {t("promoSet.until", { end: dateLabel(endsOn) })}
        </time>
      )}
    </div>
  );
}
export function SetBadge({
  set,
  locale,
  detail,
}: SetProps & { detail?: boolean }) {
  const t = getTranslator(locale);
  return set.stockQuantity ? (
    <span className={s.badge}>−{formatMoney(set.savingMinor, locale)}</span>
  ) : (
    <span className={s.out} data-stock="out">
      {t("catalog.text2")}
      {detail && <RestockNote date={set.expectedRestockOn} locale={locale} />}
    </span>
  );
}

export function SetNotify({ set, locale }: SetProps) {
  if (set.stockQuantity) return null;
  const t = getTranslator(locale);
  const name = locale === "ua" ? "«" + set.name + "»" : set.name;
  return (
    <PromoGate id={set.variantId} version={set.version}>
      <Action
        action="notify"
        value={"promo-sets/" + set.id}
        targetLabel={name}
        promoVersion={set.version}
        className={`b-link ${ui.bLink} ${s.notify}`}
      >
        <span>{t("promoSet.notify")}</span>
        <Arrow />
      </Action>
    </PromoGate>
  );
}

function PromoCard({
  set,
  locale,
  winterDecor,
}: SetProps & Pick<PromoCampaign, "winterDecor">) {
  const t = getTranslator(locale);
  const href = localizedPath(locale, "/promo-sets/" + set.id);
  return (
    <PromoGate id={set.variantId} version={set.version}>
      <article
        className={s.card + " b-rv"}
        data-set={set.id}
        data-profile={set.profileId}
        data-sold-out={set.stockQuantity === 0 || undefined}
        id={"promo-" + set.id}
      >
        <a
          className={s.photo}
          data-promo-cover=""
          href={href}
          aria-label={
            set.stockQuantity ? set.name : set.name + ", " + t("catalog.text2")
          }
        >
          {winterDecor && <Winter effect="snow" />}
          <PromoProfile set={set} />
          <SetBadge set={set} locale={locale} />
        </a>
        <div className={s.info}>
          <h3>
            <a href={href}>
              {locale === "ua" ? "«" + set.name + "»" : set.name}
            </a>
          </h3>
          {set.slogan && <p className={s.slogan}>{set.slogan}</p>}
          <SetMeasure set={set} locale={locale} />
          <SetContents set={set} locale={locale} />
          <SetPrices set={set} locale={locale} />
          {!set.stockQuantity && (
            <RestockNote date={set.expectedRestockOn} locale={locale} />
          )}
          <div className={s.actions}>
            {set.stockQuantity ? (
              <CardPurchase
                id={set.variantId}
                version={set.version}
                price={set.priceMinor}
              />
            ) : (
              <SetNotify set={set} locale={locale} />
            )}
            <a className={s.more} href={href}>
              {t("promoSet.details")}
            </a>
          </div>
        </div>
      </article>
    </PromoGate>
  );
}

export async function PromoSection({ locale }: { locale: Locale }) {
  const result = await storefrontPromoCampaign(locale);
  if (!result) return null;
  const { campaign, sets } = result;
  const t = getTranslator(locale);
  const { before, accent, after } = campaign.title[locale];
  return (
    <PromoGate>
      <PromoEntrance
        key={String(campaign.winterDecor)}
        winter={campaign.winterDecor}
        className={s.campaign}
        id="promo-sets"
        data-block="promo-sets"
        data-winter={campaign.winterDecor || undefined}
        data-tone="dark"
      >
        {campaign.winterDecor && <Winter effect="lights" />}
        <div className={s.wrap}>
          <div className={s.intro} data-promo-intro="">
            <div>
              <h2 className="b-rv">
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
              {campaign.packaging[locale] && (
                <div className={s.note + " b-rv"}>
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
              )}
              {campaign.description[locale] && (
                <p className="b-rv">{campaign.description[locale]}</p>
              )}
            </div>
            <p className="b-rv">
              {campaign.winterDecor && <Winter effect="spark" />}
              <b>{t("promoSet.limited")}</b>
              {t("promoSet.period", {
                start: dateLabel(campaign.startsOn),
                end: dateLabel(campaign.endsOn),
              })}
            </p>
          </div>
          <div className={s.grid}>
            {sets.map((set) => (
              <PromoCard
                key={set.id}
                set={set}
                locale={locale}
                winterDecor={campaign.winterDecor}
              />
            ))}
          </div>
        </div>
      </PromoEntrance>
    </PromoGate>
  );
}
