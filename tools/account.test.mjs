import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = name => readFileSync(new URL("../" + name, import.meta.url), "utf8");
const config = JSON.parse(read("vercel.json"));
const html = read("play/index.html");
const full = read("play/full.js");

test("the public password actions use the shared account service and bypass the offline cache", () => {
  const rule = config.rewrites.find(r => r.source.startsWith("/api/browser/"));
  const endpoints = rule.source.match(/\(([^)]+)\)/)[1].split("|");
  assert.equal(rule.destination, "https://geoswipe-app.onrender.com/api/browser/:action");
  for (const endpoint of ["change-password", "recovery-code", "reset-password"]) {
    assert.ok(endpoints.includes(endpoint));
    assert.ok(full.includes('"' + endpoint + '"'));
  }
  const cache = config.headers.find(r => r.source === "/api/browser/(.*)");
  assert.ok(cache.headers.some(h => h.key === "Cache-Control" && h.value.includes("no-store")));
  assert.ok(!read("play/sw.js").includes('"/api/browser/'));
});

test("phone links, recovery guidance and password-manager fields are present", () => {
  for (const entry of ["#login","#password","#reset"]) {
    assert.ok(full.includes('"' + entry + '"'));
    assert.ok(read("support/index.html").includes("/play/" + entry));
  }
  assert.match(html, /name="newPassword"[^>]+autocomplete="new-password"/);
  assert.match(html, /name="password"[^>]+autocomplete="current-password"/);
  assert.match(html, /name="code"[^>]+autocomplete="off"/);
  assert.match(html, /Forgot password\?/);
});
