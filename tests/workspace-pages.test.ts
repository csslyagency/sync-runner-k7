import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

// Pages of client work are one set of files with two addresses. What would go wrong quietly if one was forgotten:
const APP = path.join(import.meta.dirname ?? __dirname, "..", "app", "(app)");
const pages = (at: string) => (fs.readdirSync(path.join(APP, at), { recursive: true }) as string[]).filter((f) => path.basename(f) === "page.tsx").map((f) => path.dirname(f)).sort();
const read = (...at: string[]) => fs.readFileSync(path.join(APP, ...at), "utf8");

test("every page of a freelance workspace is there for a contractor, and the other way round", () => {
  assert.deepEqual(pages("c"), pages("f"));
  for (const p of pages("c")) {
    const s = read("c", p, "page.tsx");
    assert.match(s, new RegExp(`export \\{ default \\} from "@/app/\\(app\\)/f${p === "." ? "" : `/${p.replace(/[[\]]/g, "\\$&")}`}/page";`), p);
    assert.match(s, /export const metadata = \{ title: "/, `${p} has its own title`);
    // these can't be passed on from another file: a page here has to say them itself
    for (const setting of ["dynamic", "maxDuration", "revalidate"]) assert.equal(s.includes(`export const ${setting}`), read("f", p, "page.tsx").includes(`export const ${setting}`), `${p}: ${setting}`);
  }
});

test("each one asks who's there first, and tells its buttons which workspace they belong to", () => {
  for (const p of pages("f")) {
    const s = read("f", p, "page.tsx");
    assert.match(s, /await requireFreelance\(\)/, p);
    assert.match(s, /<(WorkspacePage|HereProvider)\b/, p);
    assert.doesNotMatch(s, /["'`]\/f\//, `${p}: an address that's wrong for a contractor (use baseOf)`);
  }
});

test("a button of client work always sends its page's workspace along", () => {
  const actions = fs.readFileSync(path.join(APP, "..", "actions.ts"), "utf8");
  const all = actions.split(/^(?=export async function )/m).slice(1);
  const work = all.filter((a) => /\bfreelance\./.test(a));
  assert.ok(work.length > 15, "the actions are found");
  for (const a of work) assert.match(a, /^export async function \w+\(page: number[,)][^\n]*\n  return onPage\(page, /, a.split("(")[0]);
  // shared ones (AI keys, the sender) take it too; everything else runs in Regular Jobs only
  for (const a of all.filter((a) => /workspace: "any"/.test(a) && /page: number/.test(a))) assert.match(a, /page: page \?\? null/, a.split("(")[0]);
});
