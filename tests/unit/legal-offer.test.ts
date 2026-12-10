import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import type { LegalContent } from "../../src/content/legal/index.ts";

for (const locale of ["ua", "en"]) {
  const doc = JSON.parse(
    readFileSync(`src/content/legal/${locale}/offer.json`, "utf8"),
  ) as LegalContent;

  test(`the ${locale} offer preserves all sections and publishes a dated cookie clause`, () => {
    assert.equal(doc.sections.length, 16);
    const privacy = doc.sections.filter((section) => section.id === "privacy");
    assert.equal(privacy.length, 1);
    assert.match(privacy[0]!.title, /^12\. /);
    for (let n = 1; n <= 15; n++)
      assert.ok(doc.sections[n]?.title.startsWith(`${n}. `));

    assert.match(doc.revision, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(
      new Date(doc.revision).toISOString().slice(0, 10),
      doc.revision,
    );

    const paragraphs = doc.sections.flatMap((section) => section.paragraphs);
    const anchors = paragraphs.flatMap((p) =>
      typeof p === "string" ? [] : [p.id],
    );
    assert.equal(anchors.filter((id) => id === "cookies").length, 1);
    const clause = privacy[0]!.paragraphs.at(-1);
    assert.ok(clause && typeof clause !== "string");
    assert.equal(clause.id, "cookies");
    assert.match(clause.text, /^12\.11\. /);
    assert.equal(clause.items.length, 4);
    assert.ok(clause.items.some((item) => item.includes("Google Analytics")));
    assert.ok(clause.items.some((item) => item.includes("Meta Pixel")));

    const preceding = privacy[0]!.paragraphs.slice(0, -1);
    assert.equal(preceding.length, 10);
    preceding.forEach((paragraph, index) => {
      assert.equal(typeof paragraph, "string");
      assert.ok(String(paragraph).startsWith(`12.${index + 1}. `));
      assert.match(String(paragraph), /[.!?]$/);
    });
    for (const paragraph of [clause.text, ...clause.items, clause.conclusion])
      assert.match(paragraph, /[.!?]$/);

    const text = paragraphs
      .map((p) =>
        typeof p === "string"
          ? p
          : [p.text, ...p.items, p.conclusion].join(" "),
      )
      .join(" ");
    assert.match(text, /2805800227/);
    assert.match(text, /sale@caviar.net.ua/);
    assert.doesNotMatch(text, /Page \d+/);
  });
}

const continuation = /^[a-zа-яіїєґ]/;
// A lower-case paragraph is legitimate only after a colon or semicolon.
const introduces = /[:;]$/;
const terminated = /[.!?:;»”)]$/;
const foreignCyrillic = /[ыэёъЫЭЁЪ]/;
// The offer is declarative throughout, so a question mark is a draft note.
const askingOrShouting = /[?!]/;

for (const locale of ["ua", "en"]) {
  const doc = JSON.parse(
    readFileSync(`src/content/legal/${locale}/offer.json`, "utf8"),
  ) as LegalContent;

  test(`the ${locale} offer keeps every paragraph whole`, () => {
    for (const section of doc.sections) {
      const paragraphs = section.paragraphs;
      paragraphs.forEach((paragraph, index) => {
        const text = typeof paragraph === "string" ? paragraph : paragraph.text;
        assert.equal(text, text.trim(), `padded paragraph: ${text}`);
        assert.ok(text.length > 0, `empty paragraph in ${section.title}`);
        const previous = paragraphs[index - 1];
        if (typeof paragraph !== "string" || typeof previous !== "string")
          return;
        const head = paragraph.replace(/^[•\s]+/, "");
        if (!continuation.test(head)) return;
        assert.ok(
          introduces.test(previous),
          `torn sentence in ${section.title}: «…${previous.slice(-60)}» + «${head.slice(0, 60)}…»`,
        );
      });
    }
  });

  test(`every sentence of the ${locale} offer is punctuated to its end`, () => {
    // Section 15 is the seller's details: label/value lines, not prose.
    for (const section of doc.sections.slice(0, 15))
      for (const paragraph of section.paragraphs) {
        const parts =
          typeof paragraph === "string"
            ? [paragraph]
            : [paragraph.text, ...paragraph.items, paragraph.conclusion];
        for (const part of parts)
          assert.match(part, terminated, `unfinished in ${section.title}`);
      }
  });

  test(`the ${locale} offer carries no draft note in another language`, () => {
    for (const section of doc.sections) {
      assert.doesNotMatch(section.title, foreignCyrillic);
      for (const paragraph of section.paragraphs) {
        const parts =
          typeof paragraph === "string"
            ? [paragraph]
            : [paragraph.text, ...paragraph.items, paragraph.conclusion];
        for (const part of parts) {
          assert.doesNotMatch(
            part,
            foreignCyrillic,
            `foreign Cyrillic in ${section.title}: ${part.slice(0, 80)}`,
          );
          assert.doesNotMatch(
            part,
            askingOrShouting,
            `a question or an exclamation in ${section.title}: ${part.slice(0, 80)}`,
          );
        }
      }
    }
  });
}

test("both offers carry the same clause numbering", () => {
  const numbering = (doc: LegalContent) =>
    doc.sections.flatMap((section) =>
      section.paragraphs.flatMap((paragraph) => {
        const text = typeof paragraph === "string" ? paragraph : paragraph.text;
        return /^(\d+\.\d+)\. /.exec(text)?.[1] ?? [];
      }),
    );
  const ua = numbering(
    JSON.parse(
      readFileSync("src/content/legal/ua/offer.json", "utf8"),
    ) as LegalContent,
  );
  const en = numbering(
    JSON.parse(
      readFileSync("src/content/legal/en/offer.json", "utf8"),
    ) as LegalContent,
  );
  assert.ok(ua.length > 50);
  assert.deepEqual(en, ua);
});
