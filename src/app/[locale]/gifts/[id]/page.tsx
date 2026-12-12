import { notFound } from "next/navigation";
import { JsonLd } from "@/components/seo/json-ld";
import { FooterSection } from "@/components/sections/footer";
import { Action } from "@/components/store/action";
import { StorefrontBackLink } from "@/components/store/storefront-back-link";
import { PageVisit } from "@/components/ui/page-visit";
import { Photo } from "@/components/ui/photo";
import { ui } from "@/components/ui/styles";
import { validCatalogId } from "@/domain/managed-catalog";
import { getTranslator } from "@/i18n";
import { isLocale } from "@/i18n/routing";
import { giftListing } from "@/lib/gift-listing";
import { pageMetadata } from "@/lib/metadata";
import { giftGraph } from "@/lib/seo-graph";
import { storefrontGifts } from "@/lib/server/catalog/storefront";

export const dynamic = "force-static";

export async function generateStaticParams({
  params: { locale },
}: {
  params: { locale: string };
}) {
  if (!isLocale(locale)) return [];
  return (await storefrontGifts(locale)).map(({ key }) => ({ id: key }));
}

type Props = PageProps<"/[locale]/gifts/[id]">;

async function publishedGift(params: Props["params"]) {
  const { locale, id } = await params;
  if (!isLocale(locale) || !validCatalogId(id)) notFound();
  const gift = (await storefrontGifts(locale)).find(({ key }) => key === id);
  if (!gift) notFound();
  return { locale, gift };
}

export async function generateMetadata({ params }: Props) {
  const { locale, gift } = await publishedGift(params);
  const { title, description, path, image } = giftListing(gift, locale);
  return pageMetadata(
    locale,
    title,
    description,
    path,
    image ? { url: image, alt: gift.cap } : undefined,
  );
}

export default async function GiftPage({ params }: Props) {
  const { locale, gift } = await publishedGift(params);
  const t = getTranslator(locale);
  const listing = giftListing(gift, locale);
  return (
    <div className="flex min-h-svh flex-col">
      <main
        id="main-content"
        className="mx-auto w-full max-w-7xl flex-1 px-[var(--gutter)] pt-[calc(var(--detail-header-clearance)_+_20px)] pb-[clamp(44px,6vw,80px)]"
      >
        <PageVisit />
        <JsonLd items={giftGraph(locale, listing)} />
        <StorefrontBackLink section="gifts">
          {t("gifts.detailBack")}
        </StorefrontBackLink>
        <article
          className={`mt-7 grid gap-[clamp(24px,4vw,56px)] ${gift.image ? "min-[900px]:grid-cols-2" : ""}`}
        >
          {gift.image && (
            <figure className="relative isolate aspect-[3/2] overflow-hidden min-[900px]:min-h-80 min-[900px]:aspect-auto">
              <span className="ph-b ph-img">
                <Photo
                  src={gift.image}
                  alt={gift.cap}
                  priority
                  sizes="(max-width: 899px) 92vw, (max-width: 1280px) 44vw, 560px"
                />
              </span>
            </figure>
          )}
          <div className="grid min-w-0 max-w-lg content-start justify-items-start gap-5">
            <h1 className="text-[clamp(32px,4vw,52px)] leading-[1.08] font-normal text-balance [font-family:var(--b-cond)]">
              {listing.title}
            </h1>
            <p className="text-xl">{gift.price}</p>
            {gift.items.length > 0 && (
              <section className="grid gap-2">
                <h2 className="text-lg font-medium">
                  {t("gifts.detailContents")}
                </h2>
                <ul className="list-disc space-y-1 ps-5">
                  {gift.items.map((item, index) => (
                    <li key={index}>{item}</li>
                  ))}
                </ul>
              </section>
            )}
            <p className={ui.bP}>{t("gifts.detailInquiry")}</p>
            <Action
              className={`b-btn ${ui.bBtn}`}
              action="gift"
              value={gift.key}
            >
              {t("gifts.text6")}
            </Action>
          </div>
        </article>
      </main>
      <footer data-block="footer" data-variant="b">
        <div className="v-b">
          <FooterSection locale={locale} compact />
        </div>
      </footer>
    </div>
  );
}
