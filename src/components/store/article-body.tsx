import type { JournalBlock } from "@/content/journal";
import type { Translator } from "@/i18n";

export function ArticleBody({
  heading: Heading,
  blocks,
  t,
}: {
  heading: "h2" | "h3";
  blocks: readonly JournalBlock[];
  t: Translator;
}) {
  return (
    <>
      {blocks.map(({ kind, key }) =>
        kind === "h" ? (
          <Heading key={key}>{t(key)}</Heading>
        ) : (
          <p key={key}>{t(key)}</p>
        ),
      )}
    </>
  );
}
