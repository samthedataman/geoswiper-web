import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const pages = ["index.html", "play/index.html", "play/offline.html", "support/index.html",
  "privacy/index.html", "credits/index.html", "terms/index.html"];
for (const page of pages) {
  test(page + " advertises the GeoSwiper iPhone app in its initial HTML", () => {
    const html = readFileSync(new URL("../" + page, import.meta.url), "utf8");
    const head = html.match(/<head>([\s\S]*?)<\/head>/i)?.[1];
    assert.ok(head);
    const banners = head.match(/<meta\b[^>]*name="apple-itunes-app"[^>]*>/gi) ?? [];
    assert.equal(banners.length, 1);
    assert.match(banners[0], /content="app-id=6787602895"/);
  });
}
