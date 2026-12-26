import { mkdir, writeFile } from "node:fs/promises";
import { chromium } from "playwright";
import sharp from "sharp";
import { newYearSets } from "../src/content/new-year-sets.ts";
import { layouts, reviewedProfile } from "../src/content/promo-profiles.ts";

const port = Number(process.argv[2] ?? 3187);
const origin = new URL("http://127.0.0.1:" + port);
const output = "public/assets/img/merchant-sets";
const size = 1440;
const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: size, height: size },
    javaScriptEnabled: false,
    reducedMotion: "reduce",
  });
  await page.route("**/*", (route) =>
    new URL(route.request().url()).origin === origin.origin
      ? route.continue()
      : route.abort(),
  );
  const files = new Map<string, Buffer>();
  for (const { id, data } of newYearSets) {
    const key = reviewedProfile({ ...data, profileId: data.profileId ?? id });
    if (!key) throw new Error("No reviewed composition for " + id);
    const positions = layouts[key]!;
    const url = new URL("/ua/promo-sets/" + id, origin);
    for (const side of ["profile", "top"] as const) {
      const response = await page.goto(url.href);
      if (!response?.ok()) throw new Error("Missing local fixture " + id);
      const target = page
        .locator(
          'article[data-set="' +
            id +
            '"] ' +
            (side === "profile"
              ? '[role="img"]:has([data-pack])'
              : "[data-overhead-photo]"),
        )
        .first();
      const packs = await target.evaluate(async (root, side) => {
        const ids = [
          ...document.querySelectorAll<HTMLAnchorElement>(
            "article[data-set] a[data-item]",
          ),
        ].map((a) => new URL(a.href).searchParams.get("variant"));
        const clip = document.getElementById("promo-premium")?.closest("svg");
        if (!clip) throw new Error("Missing jar clips");
        document.body.replaceChildren(clip, root);
        document.body.style.cssText =
          "margin:0;background:white;display:grid;place-items:center;height:100vh";
        root.style.cssText = "display:block;width:94vw;top:0;";
        await Promise.all(
          [...root.querySelectorAll("img")].map(async (img) => {
            img.sizes = "960px";
            await img.decode();
          }),
        );
        return side === "profile"
          ? [...root.querySelectorAll("[data-pack]")].map((el) =>
              el.getAttribute("data-pack"),
            )
          : [...root.querySelectorAll("img")].map(
              (el) => ids[Number(el.getAttribute("data-item"))],
            );
      }, side);
      const expected = positions.map(([pack]) => pack).sort();
      if (
        packs.length !== expected.length ||
        packs.sort().join() !== expected.join()
      )
        throw new Error("Unexpected composition " + id);
      const png = await page.screenshot();
      const file = await sharp(png).webp({ lossless: true }).toBuffer();
      files.set(key + "-" + side + ".webp", file);
      console.log(id, side, packs.length, file.length);
    }
  }
  await mkdir(output, { recursive: true });
  for (const [name, file] of files) await writeFile(output + "/" + name, file);
} finally {
  await browser.close();
}
