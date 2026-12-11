import type { MessageKey } from "@/i18n/index";

/**
 * The three editorial articles. They live here rather than in three components
 * so the same ordered blocks render both inside the on-page reader and on the
 * article's own address — previously the text existed only in a client overlay
 * and so did not exist for search engines at all.
 *
 * Slugs are identical in both locales so `hreflang` can pair the pages.
 */
export type JournalBlock =
  | { kind: "h" | "p"; key: MessageKey }
  | { kind: "product"; key: MessageKey; labelKey: MessageKey; slug: string };

export type JournalArticle = {
  slug: string;
  /** Index in `posts.json`, which carries the card title and photograph. */
  post: 0 | 1 | 2;
  titleKey: MessageKey;
  seoTitleKey?: MessageKey;
  summaryKey: MessageKey;
  image: string;
  /** 1200x630 link preview; see scripts/build-social-preview.ts. */
  cover: string;
  published: string;
  updated: string;
  altKey: MessageKey;
  blocks: JournalBlock[];
};

const paragraphs = (keys: MessageKey[]): JournalBlock[] =>
  keys.map((key) => ({ kind: "p", key }));

export const journal: JournalArticle[] = [
  {
    slug: "serving-caviar",
    post: 0,
    titleKey: "blog.text2",
    summaryKey: "article-0.paragraph1",
    image: "/assets/img/editorial/journal/caviar-serving-card.webp",
    cover: "/assets/img/social/journal-serving-caviar.jpg",
    published: "2026-11-15",
    updated: "2026-11-15",
    altKey: "blog.alt1",
    blocks: paragraphs([
      "article-0.paragraph1",
      "article-0.paragraph2",
      "article-0.paragraph3",
      "article-0.paragraph4",
    ]),
  },
  {
    slug: "packing-and-delivery",
    post: 1,
    titleKey: "blog.text4",
    summaryKey: "article-1.paragraph1",
    image: "/assets/img/editorial/journal/blog-jar.jpg",
    cover: "/assets/img/social/journal-packing-and-delivery.jpg",
    published: "2026-11-15",
    updated: "2026-11-15",
    altKey: "blog.alt2",
    blocks: paragraphs([
      "article-1.paragraph1",
      "article-1.paragraph2",
      "article-1.paragraph3",
    ]),
  },
  {
    slug: "sturgeon-species",
    post: 2,
    titleKey: "blog.text6",
    seoTitleKey: "article-2.seoTitle",
    summaryKey: "article-2.summary",
    image: "/assets/img/editorial/journal/sturgeon-species.webp",
    cover: "/assets/img/social/journal-sturgeon-species.jpg",
    published: "2026-11-15",
    updated: "2026-12-11",
    altKey: "blog.alt3",
    blocks: [
      { kind: "h", key: "article-2.heading1" },
      { kind: "p", key: "article-2.paragraph1" },
      {
        kind: "product",
        key: "article-2.premiumNote",
        labelKey: "article-2.premiumLink",
        slug: "premium",
      },
      { kind: "h", key: "article-2.heading2" },
      {
        kind: "product",
        key: "article-2.paragraph2",
        labelKey: "article-2.hybridLink",
        slug: "hybrid",
      },
      { kind: "h", key: "article-2.heading3" },
      {
        kind: "product",
        key: "article-2.paragraph3",
        labelKey: "article-2.sterletLink",
        slug: "sterlet",
      },
    ],
  },
];

export const journalArticle = (slug: string) =>
  journal.find((article) => article.slug === slug);

export const journalByPost = (post: number) =>
  journal.find((article) => article.post === post);
