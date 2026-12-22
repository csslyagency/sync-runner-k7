import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import type { Workspace } from "../lib/workspaces";
import { madeUpPerson, request, standInForNext, throwawayAccounts, whereTo } from "./helpers";

// Which workspace a page and a button work in: the page's address, then what the browser remembers,
// and only what the signed-in person may open. Next itself is stood in for (tests/helpers.ts).

throwawayAccounts();
standInForNext();
let session: typeof import("../lib/session");
let actions: typeof import("../lib/workspace-actions");
let currentTenant: typeof import("../lib/tenant").currentTenant;
let contracts: Workspace;
let studio: Workspace;
let second: Workspace;
let theirs: Workspace;
let signedCookie = "";

before(async () => {
  const me = await madeUpPerson("me@example.test");
  const other = await madeUpPerson("other@example.test");
  const ws = await import("../lib/workspaces");
  contracts = await ws.createFreelanceWorkspace(me.id, { name: "Contracts", mode: "contractor" });
  studio = await ws.createFreelanceWorkspace(me.id, { name: "Studio", mode: "freelance" });
  second = await ws.createFreelanceWorkspace(me.id, { name: "Second studio", mode: "freelance" });
  theirs = await ws.createFreelanceWorkspace(other.id, { name: "Theirs", mode: "freelance" });
  session = await import("../lib/session");
  actions = await import("../lib/workspace-actions");
  ({ currentTenant } = await import("../lib/tenant"));
  const { signSession } = await import("../lib/auth");
  const { getUser } = await import("../lib/accounts");
  signedCookie = await signSession(me.id, getUser(me.id)!.session_version);
});
beforeEach(() => {
  request.path = "/";
  request.dest = "";
  request.cookies = new Map([["fl_session", signedCookie]]);
});
const at = (path: string, cookies: Record<string, number> = {}) => {
  request.path = path;
  for (const [k, v] of Object.entries(cookies)) request.cookies.set(k, String(v));
};
const workspaceHere = async () => (await session.sessionTenant())?.workspace?.id ?? 0;
/** What a button of client work does, pressed on a page drawn for `page`: the workspace it ran in, or where it was sent. */
const press = async (page: unknown, workspace: "jobs" | "freelance" | "any" = "freelance") => {
  let ran: number | null = null;
  const to = await whereTo(() => session.withUser(async () => void (ran = currentTenant()?.workspace?.id ?? 0), { workspace, page }));
  return ran ?? to;
};

test("three tabs, three products, one browser", async () => {
  const remembered = { cd_ws: studio.id, cd_ws_c: contracts.id, cd_ws_f: studio.id };
  at("/jobs", remembered);
  assert.equal(await workspaceHere(), 0);
  at("/c/opportunities?age=all");
  assert.equal(await workspaceHere(), contracts.id);
  at("/f/clients/7");
  assert.equal(await workspaceHere(), studio.id);
  at("/account");
  assert.equal(await workspaceHere(), studio.id, "the account's own pages show around the last one opened");
});

test("a made-up id in a cookie, or somebody else's, opens nothing of theirs", async () => {
  for (const id of [theirs.id, 9999, -1]) {
    request.cookies = new Map([["fl_session", signedCookie]]);
    at("/f", { cd_ws: id, cd_ws_f: id, cd_ws_c: id });
    assert.equal(await workspaceHere(), 0, "two of their own to choose from: none is guessed");
    assert.equal(await whereTo(() => session.requireFreelance()), "/start?choose=1");
    assert.equal(await press(id), "/start?error=gone");
  }
  request.cookies.delete("fl_session");
  assert.equal(await whereTo(() => session.requireFreelance()), "/login");
  request.cookies.set("fl_session", `${signedCookie}x`);
  assert.equal(await whereTo(() => session.requireUser()), "/login");
});

test("a button does nothing when its page was another workspace's", async () => {
  at("/f/opportunities", { cd_ws_f: studio.id });
  assert.equal(await press(studio.id), studio.id);
  request.cookies.set("cd_ws_f", String(second.id)); // the other studio was opened in a second tab
  assert.equal(await press(studio.id), "/f?switched=1", "nothing ran, and it says so");
  assert.equal(await press(second.id), second.id);
  at("/c/proposals/1", { cd_ws_c: contracts.id });
  assert.equal(await press(studio.id), "/c?switched=1");
  assert.equal(await press(contracts.id), contracts.id, "tabs of different products don't disturb each other");
});

test("a job search's button never runs in client work, nor the other way round", async () => {
  at("/f", { cd_ws_f: studio.id });
  await assert.rejects(press(undefined, "jobs"), /Regular Jobs/);
  at("/dashboard");
  await assert.rejects(press(0, "freelance"), /contractor or freelance workspace/);
  assert.equal(await press(undefined, "jobs"), 0);
  assert.equal(await press(0, "any"), 0);
  assert.equal(await press(studio.id, "any"), "/dashboard?switched=1");
});

test("an address from before the workspace changed product leads to the same page there", async () => {
  const ws = await import("../lib/workspaces");
  ws.archiveWorkspace(second.owner_user_id, second.id);
  ws.setWorkspaceMode(studio.owner_user_id, studio.id, "contractor");
  try {
    at("/f/clients/7?tab=notes", { cd_ws_c: studio.id });
    assert.equal(await whereTo(() => session.requireFreelance()), "/c/clients/7?tab=notes");
    assert.equal(await press(studio.id), "/start?error=gone", "a button of the old page does nothing");
  } finally {
    ws.setWorkspaceMode(studio.owner_user_id, studio.id, "freelance");
  }
});

test("opening, setting up and archiving workspaces remember the right ones", async () => {
  at("/start");
  assert.equal(await whereTo(() => actions.openWorkspace(contracts.id)), "/c");
  assert.deepEqual([request.cookies.get("cd_ws"), request.cookies.get("cd_ws_c"), request.cookies.get("cd_ws_f")], [String(contracts.id), String(contracts.id), undefined]);
  assert.equal(await whereTo(() => actions.openWorkspace(studio.id, "review")), "/f/review");
  assert.equal(await whereTo(() => actions.openWorkspace(studio.id, "../admin" as "review")), "/f");
  assert.deepEqual([request.cookies.get("cd_ws"), request.cookies.get("cd_ws_c")], [String(studio.id), String(contracts.id)], "each product keeps its own");
  assert.equal(await whereTo(() => actions.openWorkspace(theirs.id)), "/start?error=gone");
  assert.equal(await whereTo(() => actions.openWorkspace(0)), "/dashboard");
  assert.equal(request.cookies.get("cd_ws"), undefined);

  const form = new FormData();
  form.set("name", "Second contracts");
  assert.equal(await whereTo(() => actions.createWorkspace("contractor", null, form)), "/c");
  const made = Number(request.cookies.get("cd_ws_c"));
  assert.ok(made > 0 && made !== contracts.id);
  const mode = new FormData();
  mode.set("mode", "freelance");
  assert.equal(await whereTo(() => actions.changeMode(made, null, mode)), "/f/settings?saved=mode#purpose");
  assert.equal(await actions.changeMode(made, null, mode), "It's for that already.");
  assert.match(await actions.changeMode(theirs.id, null, mode), /owner/);
  assert.match(await actions.renameWorkspace(theirs.id, null, form), /owner/);
  assert.equal(await whereTo(() => actions.archive(made)), "/start?archived=1");
  assert.deepEqual([request.cookies.get("cd_ws"), request.cookies.get("cd_ws_f"), request.cookies.get("cd_ws_c")], [undefined, undefined, String(made)].map((x) => (x === String(made) ? undefined : x)), "forgotten everywhere");
});
