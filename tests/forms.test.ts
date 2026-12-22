import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

/**
 * A form is reset once it's saved (components/KeepForm.tsx, and React itself for a plain one). A tick
 * box, radio button or list that React controls then shows, and sends, what it was when the page
 * opened: switched off, saved, saved again, and it's on once more. Those that are sent with a form
 * use defaultChecked, or components/Select for a list (a plain one keeps its first default for good).
 */
const files = ["components", "app"].flatMap((dir) => (fs.readdirSync(dir, { recursive: true }) as string[]).filter((f) => f.endsWith(".tsx")).map((f) => path.join(dir, f)));

/** An element's own attributes, from "<input" to the end of its tag. */
function tags(src: string, name: string): string[] {
  const out: string[] = [];
  for (const m of src.matchAll(new RegExp(`<${name}\\b`, "g"))) {
    let depth = 0;
    let i = m.index;
    for (; i < src.length; i++) {
      const c = src[i];
      if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (c === ">" && !depth) break;
    }
    out.push(src.slice(m.index, i + 1));
  }
  return out;
}
const has = (tag: string, attribute: string) => new RegExp(`\\s${attribute}=`).test(tag);

test("nothing sent with a form is a tick box, radio button or list that React controls", () => {
  assert.ok(files.length > 60, "the pages and components are where they were");
  const wrong = files.flatMap((f) => {
    const src = fs.readFileSync(f, "utf8");
    return [...tags(src, "input").filter((t) => has(t, "name") && has(t, "checked")), ...tags(src, "select").filter((t) => has(t, "name") && has(t, "value"))].map((t) => `${f}: ${t.replace(/\s+/g, " ").slice(0, 120)}`);
  });
  assert.deepEqual(wrong, []);
});

test("a list with a saved choice is components/Select, which follows what's saved", () => {
  const wrong = files.filter((f) => f !== path.join("components", "Select.tsx")).flatMap((f) => tags(fs.readFileSync(f, "utf8"), "select").filter((t) => has(t, "defaultValue")).map((t) => `${f}: ${t.replace(/\s+/g, " ").slice(0, 120)}`));
  assert.deepEqual(wrong, []);
});

test("the test sees what it looks for", () => {
  const bad = `<input type="radio" name="mode" value={m} checked={mode === m} onChange={() => pick(m)} />`;
  assert.deepEqual(tags(`<div>${bad}</div>`, "input"), [bad]);
  assert.ok(has(bad, "name") && has(bad, "checked"));
  assert.ok(!has(bad.replace("checked=", "defaultChecked="), "checked"));
});
