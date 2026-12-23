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

test("Google Play promotion and installable web play have separate manifests", () => {
  const manifest = path => JSON.parse(readFileSync(new URL("../" + path, import.meta.url), "utf8"));
  const android = manifest("android.webmanifest");
  const pwa = manifest("play/manifest.webmanifest");
  assert.equal(android.prefer_related_applications, true);
  assert.equal(pwa.prefer_related_applications, false);
  assert.equal(pwa.id, "/play/");
  assert.equal(pwa.start_url, "/play/");
  assert.equal(pwa.scope, "/play/");
  for (const app of [android, pwa]) {
    assert.deepEqual(app.related_applications, [{
      platform: "play", id: "com.geoswipe.app",
      url: "https://play.google.com/store/apps/details?id=com.geoswipe.app"
    }]);
    assert.deepEqual(app.icons.map(icon => icon.sizes), ["192x192", "512x512"]);
  }
});

test("the Android offer is available on site pages and the lobby, never offline practice", () => {
  for (const page of pages) {
    const html = readFileSync(new URL("../" + page, import.meta.url), "utf8");
    assert.equal(html.includes('src="/assets/android-offer.js"'), page !== "play/offline.html");
    assert.equal(html.includes('href="/assets/android-offer.css"'), page !== "play/offline.html");
    assert.match(html, /<link rel="manifest" href="\/play\/manifest.webmanifest">/);
  }
});
