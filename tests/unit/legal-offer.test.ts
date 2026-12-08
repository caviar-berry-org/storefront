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
    assert.equal(clause.items.length, 3);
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
