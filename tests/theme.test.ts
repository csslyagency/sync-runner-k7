// The dark theme: every pale panel, its border and its dark text has a dark version (app/theme-dark.css).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

const files = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : e.name.endsWith(".tsx") ? [path.join(dir, e.name)] : []));

test("every light-only colour the pages use has a dark version", () => {
  const css = fs.readFileSync("app/theme-dark.css", "utf8");
  const HUES = "slate|gray|zinc|stone|neutral|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose";
  const pale = new RegExp(`(?<![\\w:-])(?:bg-(?:${HUES})-(?:50|100)(?:/\\d+)?|border-(?:${HUES})-(?:100|200)|text-(?:${HUES})-(?:700|800|900))(?![\\w/])`, "g");
  // always-dark places: the sign-in and chooser pages, and the menu
  const alwaysDark = /app\/(start|login|forgot|reset|welcome|signup)\//;
  const missing = new Set<string>();
  for (const f of [...files("app"), ...files("components")].filter((x) => !alwaysDark.test(x)))
    for (const c of fs.readFileSync(f, "utf8").match(pale) ?? []) if (!css.includes(`.${c.replace("/", "\\/")}`)) missing.add(`${c} (${f})`);
  assert.deepEqual([...missing], []);
});

test("so do the ones that only show on hover, or when something is ticked", () => {
  const css = fs.readFileSync("app/theme-dark.css", "utf8");
  // brand-50 to 200, ink, muted and canvas change with the theme by themselves; these don't
  const fixed = /(?<![\w:-])((?:hover|group-hover|focus|has-\[:checked\]):(?:bg-white|text-brand-(?:600|700|800)|(?:bg|border)-(?:red|amber|emerald|sky|rose|orange|violet|indigo|teal|stone|blue)-(?:50|100|200|300)|text-(?:red|amber|emerald|sky|rose|orange|violet|indigo|teal|stone|blue)-(?:700|800|900)))(?![\w/])/g;
  const missing = new Set<string>();
  for (const f of [...files("app"), ...files("components")].filter((x) => !/app\/(start|login|forgot|reset|welcome|signup)\//.test(x)))
    for (const [, c] of fs.readFileSync(f, "utf8").matchAll(fixed)) if (!css.includes(`.${c.replace(/[[\]:]/g, "\\$&")}`)) missing.add(`${c} (${f})`);
  assert.deepEqual([...missing], []);
});

test("the button in a file field has one look, and a dark one", () => {
  assert.match(fs.readFileSync("app/theme-dark.css", "utf8"), /html\.dark ::file-selector-button \{[^}]*background:/);
  const own = [...files("app"), ...files("components")].filter((f) => /(?<![\w-])file:(?:bg|text|border|rounded|px|py|h|mr)-?/.test(fs.readFileSync(f, "utf8")));
  assert.deepEqual(own, [], "colours of its own there stay light in the dark (app/globals.css has the look)");
});

test("the main button keeps its colour in the dark, and a list keeps its arrow", () => {
  const css = fs.readFileSync("app/theme-dark.css", "utf8");
  // a plain "html.dark .btn { background }" is stronger than .btn-primary's own colour
  assert.ok(!/html\.dark \.btn(?::hover)? \{[^}]*background/.test(css), "html.dark .btn sets a background for every button");
  assert.ok(!/html\.dark \.input(?::disabled)? \{[^}]*background:/.test(css), "background: on .input takes the arrow off every list");
});
