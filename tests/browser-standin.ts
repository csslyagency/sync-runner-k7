import { AsyncLocalStorage } from "node:async_hooks";
import path from "node:path";
import { receivedIn } from "../extension/received.js";

/**
 * A stand-in for Chrome as far as the extension uses it: tabs with made-up pages, storage, alarms and
 * messages, and a worker (extension/background.js, the real one) that can be stopped at any moment and
 * started again. Nothing is opened, filled or sent anywhere. Seconds pass 500 times as fast.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

export interface Open {
  id: string;
  label: string;
  question?: string;
  type?: string;
  required?: boolean;
  options?: string[];
  suggested?: string;
  why?: string;
  personal?: boolean;
}
/** One step of a made-up form. */
export interface Step {
  /** What's still open after a fill. */
  missing?: Open[];
  /** What it asks ColdDoor. */
  questions?: Open[];
  captcha?: boolean;
  idNumber?: boolean;
  noResume?: boolean;
  /** "Check and send": nothing to fill in. */
  review?: boolean;
}
export interface Page {
  heading?: string;
  /** What the page says before anything is sent. */
  text?: string;
  steps?: Step[];
  /** A job description: its form comes with the Apply button, maybe at another address. */
  applyButton?: boolean | string;
  /** Looks until the form is there. */
  late?: number;
  autofillBox?: boolean;
  /** What happens after Submit (or the last "Continue", with sentBy "continue"). */
  after?: "says" | "silent" | "errors" | "captcha" | "sign-in" | "gone" | "closes";
  sentBy?: "submit" | "continue";
  thanks?: string;
  /** "Next" leads back to the first step for ever. */
  loops?: boolean;
  /** Runs right when Submit is pressed. */
  onPress?: () => void;
  /** What its own pop-ups say while it's worked on; without ColdDoor holding them back the page would stand still. */
  popups?: { kind: "alert" | "confirm"; text: string; on: "fill" | "submit" }[];
  held?: boolean;
  heard?: Any[];
  /** Runs right when it's being filled. */
  onFill?: () => void;

  // what was done to it
  step?: number;
  opened?: boolean;
  presses?: number;
  sent?: boolean;
  filled?: { values: Record<string, string>; saved: Any[]; suggest: Any[]; step: number }[];
  answers?: Record<string, Any>[];
  file?: { filename: string; text: string } | null;
  typed?: Record<string, string>;
  /** What stands in the fields of the form's own questions. */
  holds?: Record<string, string>;
  ticked?: string[];
  looks?: number;
  watching?: boolean;
  shown?: string[];
  box?: Any;
  note?: string;
}
interface Tab {
  id: number;
  windowId: number;
  url: string;
  title: string;
  status: "loading" | "complete";
  active: boolean;
}
interface Worker {
  n: number;
  dead: boolean;
  on: Record<string, ((...a: Any[]) => Any)[]>;
}

const COLDDOOR = "https://colddoor.vercel.app";
const FASTER = 500;
const realTimeout = globalThis.setTimeout;
const realFetch = globalThis.fetch;
const pause = (ms: number) => new Promise<void>((r) => realTimeout(r, ms));
const never = () => new Promise<never>(() => undefined);
let workers = 0;

export class Browser {
  store: { local: Record<string, Any>; session: Record<string, Any> } = { local: { server: COLDDOOR }, session: {} };
  tabs = new Map<number, Tab>();
  /** Made-up pages, by address (without what's after ? or #). */
  pages: Record<string, Page> = {};
  alarms = new Map<string, Any>();
  created: Tab[] = [];
  focused: number[] = [];
  options = 0; // times the extension's settings opened
  granted: string[];
  /** Every call to ColdDoor: [what, body, workspace]. */
  asked: { op: string; body: Any; workspace: string | null }[] = [];
  /** ColdDoor can't be reached: for every call, or for some. */
  offline: boolean | ((op: string) => boolean) = false;
  opening = 0;
  mostOpening = 0;
  private worker: Worker | null = null;
  private readonly here = new AsyncLocalStorage<Worker>();
  private next = 100;

  /** server: answers what the extension asks ColdDoor (the real API, with made-up people). */
  constructor(
    readonly manifest: { version: string; host_permissions: string[] },
    readonly server: (req: Request) => Promise<Response>,
  ) {
    this.granted = [...manifest.host_permissions];
    const standIn = this;
    Object.assign(globalThis, {
      chrome: new Proxy({}, { get: (_t, key: string) => (standIn.api() as Any)[key] }),
      fetch: (input: Any, init?: Any) => (standIn.here.getStore() ? standIn.ask(new Request(input, init)) : realFetch(input, init)),
      setTimeout: Object.assign(
        (f: (...a: Any[]) => void, ms = 0, ...a: Any[]) => {
          const w = standIn.here.getStore();
          return w ? realTimeout(() => void (w.dead || f(...a)), ms / FASTER) : realTimeout(f, ms, ...a);
        },
        realTimeout,
      ),
    });
  }

  close() {
    this.kill();
    Object.assign(globalThis, { fetch: realFetch, setTimeout: realTimeout });
    delete (globalThis as Any).chrome;
  }

  // ------------------------------------------------------------ the worker

  /** Starts the extension's worker, as the browser does when something happens. */
  async start(): Promise<void> {
    this.kill();
    const w: Worker = { n: ++workers, dead: false, on: {} };
    this.worker = w;
    // a new worker knows nothing of the one before: every file of the extension is read afresh
    const file = require.resolve("../extension/background.js");
    for (const k of Object.keys(require.cache)) if (path.dirname(k) === path.dirname(file)) delete require.cache[k];
    this.here.run(w, () => require(file));
  }
  /** The browser stops the worker: nothing it was doing goes on. */
  kill() {
    if (this.worker) this.worker.dead = true;
    this.worker = null;
  }
  /** The whole browser is closed and opened again: its pages and what was kept for the session are gone. */
  async restart(): Promise<void> {
    this.kill();
    this.tabs.clear();
    this.store.session = {};
    this.alarms.clear();
    await this.start();
    this.fire("startup");
  }
  private fire(what: string, ...a: Any[]) {
    const w = this.worker;
    if (w) for (const f of w.on[what] ?? []) this.here.run(w, () => f(...a));
  }
  alarm(name: string) {
    this.fire("alarm", { name });
  }
  /** The page in this tab was loaded again. */
  fireUpdated(id: number) {
    this.fire("updated", id, { status: "complete" });
  }
  installed(reason: string) {
    this.fire("installed", { reason });
  }

  /** What a page of ColdDoor (or of somebody else) says to the extension; "ignored" when it doesn't listen. */
  async say(msg: Any, origin = COLDDOOR): Promise<Any> {
    return this.send("external", msg, { origin });
  }
  /** What the popup says, or the box in a page (tab: that page's). */
  async inside(msg: Any, tab?: number): Promise<Any> {
    const t = tab ? this.tabs.get(tab) : null;
    return this.send("message", msg, { id: "ext", ...(t && { tab: { id: t.id }, url: t.url }) });
  }
  private send(what: string, msg: Any, sender: Any): Promise<Any> {
    return new Promise((resolve) => {
      const w = this.worker;
      if (!w) return resolve("no worker");
      const kept = (w.on[what] ?? []).some((f) => this.here.run(w, () => f(msg, sender, (r: Any) => resolve(r === undefined ? r : structuredClone(r)))) === true);
      if (!kept) resolve("ignored");
    });
  }

  // ------------------------------------------------------------ what a test looks at

  page(url: string): Page {
    return (this.pages[url.split(/[?#]/)[0]] ??= {});
  }
  tabOf(url: string): Tab | undefined {
    return [...this.tabs.values()].find((t) => t.url.split(/[?#]/)[0] === url);
  }
  /** Opens a tab as you would. */
  openTab(url: string): Tab {
    const t: Tab = { id: ++this.next, windowId: 1, url, title: this.page(url).heading ?? "", status: "complete", active: true };
    this.tabs.set(t.id, t);
    return t;
  }
  /** A page opens another one (a link with a tab of its own). */
  openFrom(opener: number, url: string): Tab {
    const t: Tab = { ...this.openTab(url), status: "loading" };
    this.tabs.set(t.id, t);
    this.fire("created", { ...this.seen(t), openerTabId: opener });
    this.load(t);
    return t;
  }
  closeTab(id: number) {
    this.tabs.delete(id);
    this.fire("removed", id);
  }
  /** Until something is so (5 s at most). */
  async until<T>(fn: () => T | Promise<T>, what = "it"): Promise<T> {
    for (const end = Date.now() + 5000; ; await pause(5)) {
      const v = await fn();
      if (v) return v;
      if (Date.now() > end) throw new Error(`waited too long for ${what}`);
    }
  }
  /** The list as ColdDoor's Dashboard sees it, by job. */
  async list(): Promise<Record<number, Any>> {
    return Object.fromEntries((await this.say({ type: "colddoor-state" })).items.map((i: Any) => [i.job, i]));
  }
  /** The list once nothing is running any more. */
  async settled(): Promise<Record<number, Any>> {
    await this.until(async () => Object.values(await this.list()).every((i) => !["queued", "opening", "filling", "submitting"].includes(i.status)), "the list to settle");
    return this.list();
  }

  // ------------------------------------------------------------ Chrome

  private readonly add = (what: string) => ({
    addListener: (f: (...a: Any[]) => Any) => void (this.here.getStore()!.on[what] ??= []).push(f),
  });
  /** One call by the worker: a stopped one never hears back. */
  private async did<T>(fn: () => T | Promise<T>): Promise<T> {
    const w = this.here.getStore();
    if (w?.dead) return never();
    try {
      const out = await fn();
      return w?.dead ? await never() : out;
    } catch (e) {
      if (w?.dead) return never();
      throw e;
    }
  }
  private may(url: string): boolean {
    const o = new URL(url);
    return this.granted.some((g) => {
      const [, scheme, host] = /^(https?):\/\/([^/]+)\//.exec(g)!;
      return o.protocol === `${scheme}:` && (host === "*" || (host.startsWith("*.") ? o.hostname === host.slice(2) || o.hostname.endsWith(host.slice(1)) : o.hostname === host));
    });
  }
  /** As the browser shows a tab to the extension: without its address when it may not enter that site. */
  private seen(t: Tab): Any {
    return this.may(t.url) ? { ...t } : { id: t.id, windowId: t.windowId, status: t.status, active: t.active };
  }
  private area(name: "local" | "session") {
    const pick = (keys: Any): string[] => (keys == null ? Object.keys(this.store[name]) : typeof keys === "string" ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys));
    return {
      get: (keys?: Any) => this.did(() => structuredClone(Object.fromEntries(pick(keys).flatMap((k) => (k in this.store[name] ? [[k, this.store[name][k]]] : []))))),
      set: (o: Any) => this.did(() => void Object.assign(this.store[name], structuredClone(o))),
      remove: (keys: Any) => this.did(() => pick(keys).forEach((k) => delete this.store[name][k])),
      setAccessLevel: () => this.did(() => undefined),
    };
  }
  private api() {
    return {
      runtime: {
        id: "ext",
        lastError: null,
        getURL: (p: string) => `chrome-extension://ext/${p}`,
        getManifest: () => this.manifest,
        openOptionsPage: () => void this.options++,
        onMessage: this.add("message"),
        onMessageExternal: this.add("external"),
        onInstalled: this.add("installed"),
        onStartup: this.add("startup"),
      },
      storage: { local: this.area("local"), session: this.area("session") },
      alarms: {
        create: (name: string, o: Any) => this.did(() => void this.alarms.set(name, o)),
        clear: (name: string) => this.did(() => this.alarms.delete(name)),
        onAlarm: this.add("alarm"),
      },
      commands: { onCommand: this.add("command") },
      windows: { update: () => this.did(() => undefined) },
      permissions: { contains: ({ origins }: { origins: string[] }) => this.did(() => origins.every((o) => this.may(o.replace(/\*$/, "")))) },
      tabs: {
        get: (id: number) =>
          this.did(() => {
            const t = this.tabs.get(id);
            if (!t) throw new Error(`No tab with id: ${id}.`);
            return this.seen(t);
          }),
        query: () => this.did(() => [...this.tabs.values()].filter((t) => t.active).map((t) => this.seen(t))),
        create: ({ url, active = true }: { url: string; active?: boolean }) =>
          this.did(() => {
            const t: Tab = { id: ++this.next, windowId: 1, url, title: this.page(url).heading ?? "", status: "loading", active };
            this.tabs.set(t.id, t);
            this.created.push(t);
            this.mostOpening = Math.max(this.mostOpening, ++this.opening);
            this.load(t);
            return this.seen(t);
          }),
        update: (id: number, o: Partial<Tab>) =>
          this.did(() => {
            const t = this.tabs.get(id);
            if (!t) throw new Error(`No tab with id: ${id}.`);
            Object.assign(t, o);
            if (o.active) this.focused.push(id);
            if (o.url) {
              t.status = "loading";
              this.opening++;
              this.load(t);
            }
            return this.seen(t);
          }),
        remove: (id: number) => this.did(() => this.closeTab(id)),
        onUpdated: this.add("updated"),
        onCreated: this.add("created"),
        onRemoved: this.add("removed"),
      },
      scripting: {
        executeScript: ({ target, func, args = [] }: Any) =>
          this.did(() => {
            const t = this.tabs.get(target.tabId);
            if (!t) throw new Error(`No tab with id: ${target.tabId}.`);
            if (!this.may(t.url)) throw new Error("Cannot access contents of the page. Extension manifest must request permission to access the respective host.");
            return [{ frameId: 0, result: this.run(t, func.name, args) }];
          }),
      },
    };
  }
  private load(t: Tab) {
    realTimeout(() => {
      this.opening--;
      t.status = "complete";
      if (this.tabs.has(t.id)) this.fire("updated", t.id, { status: "complete" });
    }, 15);
  }

  // ------------------------------------------------------------ the page

  private run(t: Tab, what: string, args: Any[]): Any {
    const p = this.page(t.url);
    if (what === "colddoorPanel") return (((p.box = args[0]), (p.note = args[0]?.busy ?? args[0]?.error)), true);
    if (what === "colddoorWatch") return void (p.watching = true);
    if (what === "colddoorDialogs") {
      if (args[0] === "hold") return void (p.held = true);
      if (args[0] === "release") p.held = false;
      return (p.heard ?? []).splice(0);
    }
    if (what === "pressApply") {
      if (!p.applyButton || p.opened) return false;
      p.opened = true;
      if (typeof p.applyButton === "string") Object.assign(t, { url: p.applyButton, title: this.page(p.applyButton).heading ?? "" });
      return true;
    }
    if (what !== "colddoorPage") throw new Error(`unexpected function ${what}`);
    const [mode, o = {}] = args as [string, Any];
    for (const x of (p.popups ?? []).filter((x) => x.on === mode)) {
      if (!p.held) throw new Error("the page stands still behind a pop-up");
      (p.heard ??= []).push({ kind: x.kind, text: x.text, times: 1 });
    }
    const steps = p.steps ?? [{}];
    const n = p.step ?? 0;
    const s = steps[n];
    const last = n === steps.length - 1 && p.sentBy !== "continue";
    const away = Boolean(p.sent) && ["says", "gone", "sign-in"].includes(p.after ?? "says");
    const form = !away && (!p.applyButton || p.opened === true) && (p.looks ?? 0) >= (p.late ?? 0);
    const open = (s.missing ?? []).filter((m) => !(m.id in (p.typed ?? {})) && !(p.ticked ?? []).includes(m.id));
    const base = { filled: [], check: [], missing: [], ai: [], ticked: [], questions: [], list: [], kept: 0, resume: "none", done: [], failed: [], into: {} };
    const has = form && !s.review;
    if (mode === "scan") {
      p.looks = (p.looks ?? 0) + 1;
      return {
        url: t.url, top: true, heading: p.heading ?? "", fields: has ? 4 : 0, resumeInputs: has && !s.noResume ? 1 : 0, askable: has ? (s.questions?.length ?? 0) : 0, answered: p.filled?.length ? 4 : 0, needsKit: false, kinds: [],
        autofillBox: Boolean(p.autofillBox), captcha: form && Boolean(s.captcha), steps: form && !last, submit: form && last, step: form ? `step ${n + 1}: ${[...(s.missing ?? []), ...(s.questions ?? [])].map((x) => x.label).join("|")}` : "", stepNow: steps.length > 1 ? n + 1 : null, stepsAll: steps.length > 1 ? steps.length : null,
      };
    }
    if (mode === "attach") {
      if (!has || s.noResume || !o.resume || (o.first && !p.autofillBox)) return base;
      p.file = { filename: o.resume.filename, text: Buffer.from(o.resume.base64, "base64").toString() };
      return { ...base, resume: "attached", resumeRequired: true, list: [{ id: "cv", label: "Résumé", value: o.resume.filename, from: "file", sure: true, why: null }] };
    }
    if (mode === "fill") {
      if (o.only) return base;
      (p.filled ??= []).push({ values: o.values, saved: o.saved, suggest: o.suggest, step: n });
      p.onFill?.();
      // looked at again: everything has something in it by now, and that's all a page that drew itself anew can tell
      if (o.again) return { ...base, list: [`email-${n}`, ...(s.questions ?? []).map((q) => q.id)].map((id) => ({ id, label: id, value: null, from: "kept", sure: true, why: null })) };
      return {
        ...base, filled: [{ kind: "email", label: "Email" }], missing: open, check: open.map((m) => ({ label: m.label, why: m.why ?? "Your answer" })), idNumber: Boolean(s.idNumber),
        questions: o.ask ? (s.questions ?? []) : [], list: [{ id: `email-${n}`, label: "Email", value: o.values.email, from: "profile", sure: true, why: null }],
      };
    }
    if (mode === "answer") {
      (p.answers ??= []).push(o);
      const out = { ...base, ai: [] as Any[], missing: [] as Any[], check: [] as Any[], list: [] as Any[] };
      for (const q of s.questions ?? []) {
        const v = o.answers[q.id];
        const f = o.fields?.[q.id] ?? {};
        const sure = o.basis?.[q.id] !== "unsure";
        if (f.yours) {
          // only you can say it: left empty
          out.missing.push({ ...q, question: q.label, required: q.required !== false, suggested: v || undefined, yours: true, why: f.why });
          out.list.push({ id: q.id, label: q.label, value: v || null, from: "missing", sure: false, why: f.why ?? null });
          continue;
        }
        if (v) (p.holds ??= {})[q.id] = v;
        if (v) out.ai.push({ id: q.id, label: q.label, question: q.label, answer: v, basis: o.basis?.[q.id], from: f.from, why: f.why ?? null, type: "text" });
        if (v) out.list.push({ id: q.id, label: q.label, value: v, from: sure ? f.from : "missing", sure, why: f.why ?? null });
        if (!v || !sure) (out.missing.push({ ...q, id: `m-${q.id}`, question: q.label, required: q.required !== false, suggested: v || undefined }), out.check.push({ label: q.label, why: f.why ?? "Your answer" }));
      }
      return out;
    }
    if (mode === "set") {
      Object.assign((p.typed ??= {}), o.answers);
      // an open question has a name of its own ("m-q1"), besides its field's ("q1")
      const field = (id: string) => (s.questions?.some((q) => `m-${q.id}` === id) ? id.slice(2) : id);
      for (const [id, v] of Object.entries(o.answers as Record<string, string>)) (p.holds ??= {})[field(id)] = v;
      return { ...base, done: Object.keys(o.answers), into: Object.fromEntries(Object.keys(o.answers).map((id) => [id, field(id)])), list: Object.entries(o.answers).map(([id, value]) => ({ id: field(id), label: field(id), value: value || null, from: value ? "typed" : "left", sure: true, why: null })) };
    }
    if (mode === "tick") return ((p.ticked ??= []).push(...o.ids), { ...base, done: o.ids });
    if (mode === "show") return ((p.shown ??= []).push(o.id), base);
    if (mode === "submit" || mode === "next") {
      if (mode === "submit" && !last) return { ...base, state: "steps" };
      if (mode === "next" && last) return { ...base, state: "last" };
      const need = open.filter((m) => m.required !== false);
      if (need.length) return { ...base, state: "missing", empty: need.map((m) => m.label), missing: need };
      if (s.captcha) return { ...base, state: "captcha" };
      if (mode === "next" && n < steps.length - 1) return ((p.step = n + 1), { ...base, state: "moved" });
      if (mode === "next" && p.loops) return ((p.step = 0), { ...base, state: "moved" });
      p.presses = (p.presses ?? 0) + 1;
      p.sent = true;
      if (p.after === "closes") realTimeout(() => this.closeTab(t.id), 0);
      if (p.after === "gone") t.url = `${t.url.split(/[?#]/)[0]}/thanks`;
      if (p.after === "gone") this.pages[t.url] = { ...p, presses: 0 };
      p.onPress?.();
      return { ...base, state: mode === "submit" ? "clicked" : "moved" };
    }
    if (mode === "check") {
      const words = [p.text ?? "", p.sent && (p.after ?? "says") === "says" ? (p.thanks ?? "Thank you for applying to Acme!") : ""].join("\n");
      const yes = o.words ? new RegExp(o.words.received, "iu") : null;
      return {
        ...base, url: t.url, said: receivedIn(words).filter((x) => !yes || yes.test(x)), reference: /reference (\w+-\d+)/i.exec(words)?.[1] ?? null, thanks: /\/thanks$/.test(t.url), empty: !form,
        invalid: p.sent && p.after === "errors" ? ["Phone"] : [], errors: [], captcha: (form && Boolean(s.captcha)) || (Boolean(p.sent) && p.after === "captcha"), signIn: Boolean(p.sent) && p.after === "sign-in",
      };
    }
    throw new Error(`unexpected mode ${mode}`);
  }

  // ------------------------------------------------------------ ColdDoor

  private ask(req: Request): Promise<Response> {
    return this.did(async () => {
      const op = new URL(req.url).pathname.replace(/^\/api\/ext\//, "");
      const text = req.method === "POST" ? await req.clone().text() : "";
      this.asked.push({ op, body: text ? JSON.parse(text) : null, workspace: req.headers.get("x-colddoor-workspace") });
      if (this.offline === true || (typeof this.offline === "function" && this.offline(op))) throw new TypeError("fetch failed");
      return this.here.exit(() => this.server(req)); // ColdDoor's own clock isn't sped up
    });
  }
}
