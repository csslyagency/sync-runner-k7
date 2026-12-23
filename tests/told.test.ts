import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { WentTo, standInForNext } from "./helpers";

/** What a person reads when a button's work is refused, and what they never read. */

// Next's own handling of what's thrown on the server, before the rest of Next is stood in for
(globalThis as { AsyncLocalStorage?: unknown }).AsyncLocalStorage ??= AsyncLocalStorage; // Next's server puts it there
type Handler = (thrown: unknown) => string | undefined;
const { createReactServerErrorHandler } = require("next/dist/server/app-render/create-error-handler") as {
  createReactServerErrorHandler: (format: boolean, prerendering: boolean, seen: Map<string, unknown>, report: () => void) => Handler;
};
standInForNext();
/** What the browser is given for something thrown on the server: Next's text, and the digest. */
const crossed = (thrown: unknown) => {
  const digest = createReactServerErrorHandler(false, false, new Map(), () => {})(thrown);
  return Object.assign(new Error("An error occurred in the Server Components render."), { digest });
};

test("the app's own sentences reach the person, and nothing else does", async () => {
  const { sentenceOf, Told } = await import("../lib/told");
  const { whyNot } = await import("../components/why-not");
  const { AccountError } = await import("../lib/accounts");
  const { SpendLimitError } = await import("../lib/ai-errors");
  const { ProposalError } = await import("../lib/freelance/proposal-error");
  for (const e of [new Told("Connect Gemini in Settings first."), new AccountError("Sign in again.", "closed"), new SpendLimitError("Claude's limit is used up."), new ProposalError("“Ünïcode”: 50 % & <b>")]) {
    assert.equal(whyNot(crossed(e)), e.message);
    assert.equal(sentenceOf(e), e.message, "and on the server");
  }
  for (const e of [new Error("no such column: password_hash in /var/task/lib/db.js"), new TypeError("Cannot read properties of undefined"), "text", { digest: 7 }, null]) {
    assert.equal(whyNot(e === null ? null : crossed(e)), "That didn't work. Look whether it was done before you try again.");
  }
});

test("offline, a page from before an update, and a button that leads elsewhere", async () => {
  const { whyNot } = await import("../components/why-not");
  for (const text of ["Failed to fetch", "NetworkError when attempting to fetch resource.", "Load failed"]) assert.match(whyNot(new TypeError(text)), /couldn't be reached/);
  assert.match(whyNot(Object.assign(new Error("Server Action \"x\" was not found on the server."), { name: "UnrecognizedActionError" })), /Reload the page/);
  assert.throws(() => whyNot(new WentTo("/start")), WentTo);
});

test("no part of the interface shows a thrown error's own text", () => {
  const root = path.resolve(__dirname, "..");
  const files = ["components", "app"].flatMap((d) => (fs.readdirSync(path.join(root, d), { recursive: true }) as string[]).filter((f) => f.endsWith(".tsx")).map((f) => path.join(root, d, f)));
  assert.ok(files.length > 100);
  const shown = files.filter((f) => /\b(e|err|error)(\.message| as Error\)\.message)|String\((e|err|error)\)/.test(fs.readFileSync(f, "utf8")));
  assert.deepEqual(shown.map((f) => path.relative(root, f)), [], "components/why-not.ts says it instead");
});
