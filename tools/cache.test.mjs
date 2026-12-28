// node --test tools/cache.test.mjs
// After changing play/sw.js or any file it caches: node tools/cache-stamp.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { cached, fromDisk, restamp, stamp, stamped } from "./cache-stamp.mjs";

const read = name => readFileSync(new URL("../" + name, import.meta.url), "utf8");
const worker = read("play/sw.js");
const prefix = "geoswiper-five-";

test("the offline cache is named after the worker and every file it holds", () => {
  assert.equal(stamped(worker), stamp(worker),
    "A cached game file or play/sw.js changed. Run: node tools/cache-stamp.mjs");
  assert.match(stamped(worker), /^[0-9a-f]{12}$/);
  assert.equal(restamp(worker), worker);
});

test("changing any cached file, the list or the worker itself changes the name", () => {
  const paths = cached(worker), current = stamp(worker), names = new Set([current]);
  assert.ok(paths.length >= 39);
  for (const path of ["/play/", "/play/full.js", "/play/multiplayer.js", "/play/engine.mjs", "/play/full.css"]) {
    assert.ok(paths.includes(path), path);
  }
  for (const path of paths) {
    const changed = stamp(worker, name => name === path ? Buffer.concat([fromDisk(name), Buffer.from(" ")]) : fromDisk(name));
    assert.ok(!names.has(changed), path);
    names.add(changed);
  }
  const shorter = worker.replace('"/play/road.png",', "");
  assert.notEqual(shorter, worker);
  assert.notEqual(stamp(shorter), current);
  assert.notEqual(stamp(worker.replace("12000", "9000")), current);
  // The name does not feed itself, so stamping settles in one run.
  assert.equal(stamp(worker.replace(stamped(worker), "15")), current);
});

// Runs the worker against in-memory caches. `broken` paths never download.
function browser(source, stores, broken = []) {
  const listeners = {}, log = [];
  const caches = {
    async keys() { return [...stores.keys()]; },
    async open(key) {
      if (!stores.has(key)) stores.set(key, new Map());
      const files = stores.get(key);
      return { async put(url, body) { files.set(url, body.text); }, async match(url) { return files.get(url); } };
    },
    async delete(key) { stores.delete(key); }
  };
  const self = {
    location: { origin: "https://geoswiper.com" },
    clients: { async matchAll() { return []; }, async claim() { log.push("claim"); } },
    async skipWaiting() { log.push("skip"); },
    addEventListener(name, listener) { listeners[name] = listener; }
  };
  const fetch = async url => {
    if (broken.includes(url)) throw new Error("offline");
    return { ok: true, redirected: false, text: source.length + " " + url };
  };
  // Retry pauses run at once. The 12 s abort never fires.
  const setTimeout = (run, ms) => { if (ms < 12000) queueMicrotask(run); };
  const name = runInNewContext(source + "\ncacheName", { self, caches, fetch, URL, AbortController, setTimeout, clearTimeout() {} });
  const run = async event => { let work; listeners[event]({ waitUntil(job) { work = job; } }); await work; };
  return { name, log, run };
}

test("a release installs beside the running version and replaces it only when complete", async () => {
  const stores = new Map();
  const first = browser(worker, stores);
  await first.run("install");
  await first.run("activate");
  assert.deepEqual([...stores.keys()], [first.name]);
  const before = new Map(stores.get(first.name));
  assert.deepEqual([...before.keys()].sort(), cached(worker).sort());

  // The next release changed one game file and was stamped.
  const release = restamp(worker, path => path === "/play/full.js" ? Buffer.from("fixed") : fromDisk(path));
  assert.notEqual(stamped(release), stamped(worker));

  const failed = browser(release, stores, ["/play/engine.mjs"]);
  assert.equal(failed.name, prefix + stamped(release));
  await assert.rejects(failed.run("install"));
  assert.deepEqual(failed.log, []);
  assert.deepEqual(stores.get(first.name), before);

  const next = browser(release, stores);
  await next.run("install");
  assert.deepEqual(next.log, ["skip"]);
  assert.deepEqual(stores.get(first.name), before);
  assert.deepEqual([...stores.get(next.name).keys()].sort(), cached(release).sort());
  await next.run("activate");
  assert.deepEqual([...stores.keys()], [next.name]);
});

test("the lobby shows that it is loading until the game script has attached its buttons", () => {
  const html = read("play/index.html"), full = read("play/full.js");
  assert.match(html, /<script src="\/play\/full\.js" type="module"><\/script>/);
  assert.match(html, /<body class="starting">/);
  assert.match(html, /<p id="starting" role="status">Loading the game…<span>[^<]*reload this page\.<\/span><\/p>\s*<main id="lobby">/);
  assert.match(html, /\.starting \.top button,\.starting #lobby :is\(\.primary,\.ghost,\.length button\)\{pointer-events:none;/);
  assert.match(html, /<noscript><style>#starting\{display:none!important\}<\/style><\/noscript>/);
  // Last statement: a script that failed to load or threw part-way never clears the state.
  assert.match(full, /\ndocument\.body\.classList\.remove\("starting"\);\s*$/);
  assert.ok(!/"starting"/.test(full.slice(0, full.lastIndexOf("document.body.classList"))));
});
