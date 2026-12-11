import Link from "next/link";
import type { JournalBlock } from "@/content/journal";
import type { Translator } from "@/i18n";
import { localizedPath, type Locale } from "@/i18n/routing";

export function ArticleBody({
  heading: Heading,
  blocks,
  locale,
  t,
  onProductNavigate,
}: {
  heading: "h2" | "h3";
  blocks: readonly JournalBlock[];
  locale: Locale;
  t: Translator;
  onProductNavigate?: () => void;
}) {
  return (
    <>
      {blocks.map((block) => {
        const { key } = block;
        const copy = t(key);
        if (block.kind === "h") return <Heading key={key}>{copy}</Heading>;
        if (block.kind !== "product") return <p key={key}>{copy}</p>;

        const [before, after] = copy.split("{product}");
        return (
          <p key={key}>
            {before}
            <Link
              className="underline decoration-[var(--b-gold-d)] underline-offset-4 hover:decoration-current"
              href={localizedPath(locale, `/products/${block.slug}`)}
              onNavigate={onProductNavigate}
              prefetch={false}
            >
              {t(block.labelKey)}
            </Link>
            {after}
          </p>
        );
      })}
    </>
  );
}
