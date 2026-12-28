// node tools/cache-stamp.mjs
// Names the offline cache in play/sw.js after the bytes of the worker and of
// every file it caches. A changed game file then always installs as a new
// version. tools/ is not deployed, so the name is checked in; cache.test.mjs
// fails when it is out of date.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { runInNewContext } from "node:vm";

const root = new URL("../", import.meta.url);
const worker = new URL("play/sw.js", root);
const name = /cacheName=prefix\+"([^"]*)"/;
const named = (source, value) => source.replace(name, 'cacheName=prefix+"' + value + '"');
export const fromDisk = path => readFileSync(new URL((path.endsWith("/") ? path + "index.html" : path).slice(1), root));
export const cached = source => Array.from(runInNewContext(source + "\noffline", { self: { addEventListener() {} } }));
export const stamped = source => source.match(name)?.[1];

export function stamp(source = readFileSync(worker, "utf8"), read = fromDisk) {
  if (!name.test(source)) throw new Error("Check cacheName in play/sw.js");
  const hash = createHash("sha256").update(named(source, ""));
  for (const path of cached(source)) hash.update("\0" + path + "\0").update(read(path));
  return hash.digest("hex").slice(0, 12);
}
export const restamp = (source, read) => named(source, stamp(source, read));

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const source = readFileSync(worker, "utf8"), next = restamp(source);
  if (next !== source) writeFileSync(worker, next);
  console.log((next === source ? "Current: " : "Stamped: ") + stamped(next) + " in " + fileURLToPath(worker));
}
