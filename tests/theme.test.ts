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
