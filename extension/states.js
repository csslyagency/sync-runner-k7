/**
 * What can happen to one application, and what a page says after Submit was pressed. Plain rules with no
 * browser in them, so they can be tested on their own.
 *
 *   queued → opening → filling → needs (something only you know) or ready (everything is in)
 *          → submitting (Submit was pressed)
 *          → submitted (the site said so in its own words, or you did)
 *          → unsure (nobody knows: never filled or pressed again until you say it didn't arrive)
 *          → needs or page (nothing went out: the site asks for something)
 *   blocked, failed, closed: stopped before Submit; it can start again
 */
const NEXT = {
  queued: ["opening", "blocked", "failed", "closed"],
  opening: ["opening", "filling", "queued", "blocked", "failed", "closed"],
  filling: ["filling", "needs", "ready", "page", "submitted", "unsure", "queued", "blocked", "failed", "closed"], // submitted, unsure: a form sent with its last "Continue"
  needs: ["needs", "ready", "page", "filling", "submitting", "submitted", "unsure", "closed"],
  ready: ["needs", "ready", "page", "filling", "submitting", "submitted", "unsure", "closed"],
  page: ["needs", "ready", "page", "filling", "submitting", "submitted", "unsure", "closed"],
  submitting: ["submitted", "unsure", "needs", "ready", "page"],
  unsure: ["unsure", "submitted", "closed"],
  submitted: ["submitted", "closed"], // closed: you took "applied" back
  blocked: ["queued", "blocked", "closed", "submitted"],
  failed: ["queued", "failed", "closed", "submitted"],
  closed: ["queued", "closed", "submitted"],
};
export const STATUSES = Object.keys(NEXT);
/** Something is running for it right now. */
export const WORKING = new Set(["queued", "opening", "filling", "submitting"]);

/** The item in its new state; the item as it was when that step isn't allowed from where it is. */
export function move(item, patch) {
  const to = patch.status ?? item.status;
  if (to !== item.status && !NEXT[item.status]?.includes(to)) return item;
  return { ...item, ...patch, at: Date.now() };
}
export const canMove = (from, to) => from === to || Boolean(NEXT[from]?.includes(to));

/** May this job be started (again)? One that may have gone out never is. */
export const canStart = (item) => !item || ["failed", "closed", "blocked"].includes(item.status);

const KEEP_MS = 7 * 86_400_000;
/** What's kept on disk about an item: what it is and where it stood, not the answers. */
export const slim = ({ job, workspace, who, url, title, company, status, message, reason, auto, attempt, at, sentByItself, step }) => ({ job, workspace, who, url, title, company, status, message, reason, auto, attempt, at, sentByItself, step });

/** The list after the browser (or the extension) was started again: every page of before is gone. */
export function restored(batch, now = Date.now()) {
  const items = {};
  for (const [id, i] of Object.entries(batch?.items ?? {})) {
    if (!i || now - (i.at ?? 0) > KEEP_MS) continue;
    const base = { missing: [], check: [], ai: [], filled: 0, ...i, tabId: null, auto: false };
    if (i.status === "submitting" || i.status === "unsure") items[id] = { ...base, status: "unsure", message: "Submit was pressed just before the browser closed, so nobody knows whether it arrived. Look for a confirmation email." };
    else if (i.status === "submitted") items[id] = base;
    else items[id] = { ...base, status: "closed", message: "The browser was closed before this one was sent. Fill it again to go on." };
  }
  return { order: (batch?.order ?? []).filter((id) => items[id]), items };
}

/** The status after a fill: ready when nothing required is open. */
export function afterFill(r) {
  const noFile = Boolean(r.resumeBox) && !["attached", "kept"].includes(r.resume);
  return {
    missing: r.missing ?? [],
    check: (r.check ?? []).slice(0, 30),
    ai: (r.ai ?? []).slice(0, 30),
    list: (r.list ?? []).slice(0, 80),
    by: r.by ?? null,
    filled: r.filled ?? 0,
    resume: r.resume ?? "none",
    resumeName: r.resumeName ?? null,
    captcha: Boolean(r.captcha),
    steps: Boolean(r.steps),
    step: r.step ?? 1,
    note: r.note ?? null,
    status: (r.missing ?? []).some((m) => m.required) || (noFile && r.resumeRequired !== false) ? "needs" : "ready",
    message: noFile ? "Your résumé didn't go in: open the page and attach it." : r.steps ? "This step is filled. The form has more: go to the next step." : null,
  };
}

const uniq = (list) => [...new Set(list.filter(Boolean))];

/**
 * What the page says after Submit was pressed. before: how it looked just before; now: every frame of
 * the page as it is; gone: the form isn't there any more. null: nothing clear yet, keep looking.
 *
 * Only the site's own words that weren't there before count as "submitted". An address, a form that went
 * away or a button that stopped working are written down as signs, never taken as proof.
 */
export function verdict(before, now, { gone = false, seconds = 0 } = {}) {
  const old = new Set(before?.said ?? []);
  const fresh = uniq(now.flatMap((c) => c.said ?? [])).filter((s) => !old.has(s));
  if (fresh.length) return { state: "submitted", proof: fresh[0], reference: now.map((c) => c.reference).find(Boolean) ?? null };
  if (seconds < 3) return null;
  const wrong = uniq(now.flatMap((c) => [...(c.invalid ?? []), ...(c.errors ?? [])]));
  if (wrong.length && !gone) return { state: "errors", errors: wrong.slice(0, 6), message: `The site asks to fix: ${wrong.slice(0, 4).join("; ")}` };
  if (now.some((c) => c.captcha)) return { state: "captcha", message: "The site wants a CAPTCHA solved. Open the page, solve it and finish there." };
  if (gone && now.some((c) => c.signIn)) return { state: "sign-in", message: "The site wants you to sign in. Open the page to finish." };
  return null;
}

/** What stands for or against it having gone, for your record: a few facts about the page, nothing you typed. */
export function signsOf(before, now, { gone = false } = {}) {
  const c = now[0];
  const signs = [];
  if (gone) signs.push("The form went away");
  else if (now.length) signs.push("The form was still there");
  else signs.push("The page couldn't be read any more");
  if (c?.thanks) signs.push("The new address looks like a thank-you page");
  if (c?.url && before?.url && c.url.split("?")[0] !== before.url.split("?")[0]) signs.push("The page moved to another address");
  for (const e of uniq(now.flatMap((x) => x.errors ?? [])).slice(0, 2)) signs.push(`It showed: ${e}`);
  return signs;
}

/** What a press came to, for ColdDoor: submitted, not-sent (nothing went out, it can be pressed again) or unknown. */
export const resultOf = (r) => (r.state === "submitted" ? "submitted" : !r.pressed || r.state === "errors" ? "not-sent" : "unknown");
