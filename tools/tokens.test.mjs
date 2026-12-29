import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = path => readFileSync(new URL(path, root), "utf8");
const tokens = JSON.parse(read("tools/tokens.json"));
const BLOCK = /\/\* gs-tokens:start[\s\S]*?\/\* gs-tokens:end \*\//;
const sheets = readdirSync(root, { recursive: true })
  .map(path => path.replaceAll("\\", "/"))
  .filter(path => path.endsWith(".css") && !/(^|\/)(node_modules|\.git)\//.test(path));

// "file.css: literal" entries that have to stay, each with its reason. None today.
const ALLOWED = new Set([]);

// ground0 -> ground-0, onAccent -> on-accent
const kebab = name => name.replace(/([A-Z]|\d+)/g, "-$1").toLowerCase();
const rgb = hex => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16)).join(",");

for (const path of ["assets/site.css", "account/account.css"]) {
  test(path + " carries the colours of tools/tokens.json", () => {
    const block = read(path).match(BLOCK)?.[0];
    assert.ok(block, "the generated block is missing");
    const css = Object.fromEntries([...block.matchAll(/--gs-([\w-]+):([^;]+);/g)].map(m => [m[1], m[2].trim()]));
    const expected = {};
    for (const [name, value] of Object.entries(tokens.color)) {
      expected[kebab(name)] = value.toLowerCase();
      if (kebab(name) + "-rgb" in css) expected[kebab(name) + "-rgb"] = rgb(value);
    }
    for (const [name, value] of Object.entries(tokens.alpha)) expected[kebab(name) + "-alpha"] = String(value);
    assert.deepEqual(css, expected);
  });
}

test("no stylesheet holds a colour of its own", () => {
  assert.ok(sheets.length >= 7);
  const found = [];
  for (const path of sheets) {
    const css = read(path).replace(BLOCK, "").replace(/\/\*[\s\S]*?\*\//g, "");
    // Look only at declaration values, so an id selector such as #add is not read as a colour.
    for (const [, value] of css.matchAll(/:([^:;{}]+)(?=[;}])/g)) {
      const literals = value.match(/#[0-9a-f]{3,8}\b|\b(?:rgb|hsl)a?\(\s*[\d.][^)]*\)|(?<![\w-])(?:white|black)(?![\w-])/gi) ?? [];
      for (const literal of literals) if (!ALLOWED.has(path + ": " + literal)) found.push(path + ": " + literal);
    }
  }
  assert.deepEqual(found, []);
});

test("every --gs- variable a stylesheet uses exists", () => {
  for (const path of sheets) {
    const css = read(path);
    const known = path.startsWith("account/") || path.startsWith("connect/") ? read("account/account.css") : read("assets/site.css");
    for (const [, name] of css.matchAll(/var\((--gs-[\w-]+)/g)) assert.ok(known.includes(name + ":"), path + " uses " + name);
  }
});
