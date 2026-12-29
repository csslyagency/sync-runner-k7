import { aiReady, QuotaError } from "../ai";
import { checkEmail } from "../email-check";
import { postAsks } from "../post-asks";
import type { RunLogger } from "../runner";
import { oneAtATime } from "../send-state";
import { isWorkAddress } from "../settings";
import { stoppedForAll } from "../stop";
import { currentTenant } from "../tenant";
import { asksBeyond, haveFrom } from "./asks";
import { AUTO_MODES, isAutoMode } from "./auto-modes";
import { channelFor } from "./channel";
import { boxOf, chosenBy, mailboxChoice, readyBox, type Box } from "./mailbox";
import { approve, fileFor, inTheWay, lookInSent, notForYou, OFFICE_HOURS, planTime, sendDue, takeBack, yearsAgainst, type Hours } from "./outbox";
import { getBusinessProfile } from "./profile";
import { ProposalError } from "./proposal-error";
import { getProposal, holdProposal, writeProposal, writingGaps, type Proposal } from "./proposals";
import { readDue } from "./replies";
import { freelanceDb } from "./schema";
import { insertSend, type Send } from "./sends";
import { getWorkSearch } from "./search";
import { byPresentRules, comparedByPresentRules, getOpportunity, whoIsLooking, type Opportunity } from "./store";
import { leftNote } from "../text-checks";
import { noteWorkDay, today } from "./work-days";
import { workFile } from "./work-file";
import { pickFor, tailorQueued } from "../tailored";
import { touchWork } from "./work-next";
import { getAutomation, putAutomation, rest, resting, tidyAutomation, wakeUp, type Automation } from "./work-settings";

/**
 * What a contractor or freelance workspace may do by itself (23 Dec 2026). Off until its owner
 * switches it on, one step at a time (lib/freelance/auto-modes.ts).
 *
 * Sending by itself is for the plain case only: a fresh listing you clearly may take, that asks for
 * applications at an address in so many words, whose text holds nothing the profile and the post
 * don't back up. Everything else waits for you with its reasons. It never places a bid on a
 * marketplace, fills in a form, accepts terms, answers a message, or writes to anyone twice.
 */

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

// ---------------------------------------------------------------- what stands against it

/** From the listing alone, before anything is written: why this one isn't for sending by itself. */
export function againstListing(o: Opportunity, a: Automation, at = Date.now()): string[] {
  const out: string[] = [];
  const route = channelFor(o);
  if (route.via !== "email") out.push(route.via === "marketplace" ? "It goes on the marketplace's own page: ColdDoor never bids for you." : route.via === "form" ? "It goes through their own application form." : "It goes on the project's own page.");
  else if (route.sure !== "asked") out.push(`The post names ${route.to}, but doesn't ask for applications there.`);
  else if (route.others.length) out.push(`The post asks for applications at more than one address (${[route.to, ...route.others].join(", ")}): pick the right one.`);
  if (route.to && isWorkAddress(route.to)) out.push(`${route.to} is at a blocked (work) domain.`);
  if (o.closedAt) out.push("It was taken down.");
  if (o.expiresAt && Date.parse(o.expiresAt) < at) out.push("Its closing date has passed.");
  const posted = Date.parse(o.postedAt ?? "");
  if (!Number.isFinite(posted)) out.push("When it was posted isn't known.");
  else if (at - posted > a.maxAgeHours * HOUR) out.push(`It was posted more than ${a.maxAgeHours} hours ago.`);
  if (o.can !== "yes") out.push(`${o.can === "no" ? "It isn't open to you" : "It isn't clear that it's open to you"}${o.canWhy.length ? `: ${o.canWhy.join("; ")}` : "."}`);
  if (o.sure !== "high" && o.sure !== "medium") out.push("The post says too little to judge it by.");
  if ((o.score ?? 0) < a.minScore) out.push(`Its match is ${o.score ?? "not worked out"}, under your ${a.minScore}.`);
  if (o.flags.length) out.push(`Warning signs: ${o.flags.join("; ")}.`);
  const years = yearsAgainst(o);
  if (years) out.push(years);
  if (o.cls === "part_time") out.push("It's part-time employment, not client work.");
  if (o.belongs.work === "unclear") out.push("What kind of work it is isn't clear.");
  const asks = postAsks(o.description);
  if (asks.traps.length || asks.checks.length) out.push("It asks applicants to put something special in: that's yours to decide.");
  const beyond = asksBeyond(o.description, haveFrom(getBusinessProfile(), Boolean(workFile())));
  if (beyond.length) out.push(`It asks for ${beyond.join(", ")}.`);
  return out;
}

/** From what was written. */
export function againstText(pr: Proposal): string[] {
  const out: string[] = [];
  if (pr.toBy === "you") out.push("You gave the address yourself.");
  if (pr.unchecked.length) out.push(`Figures that neither your profile nor the post has: ${pr.unchecked.join(", ")}.`);
  out.push(...pr.checks);
  if (!pr.checks.length && leftNote(`${pr.subject}\n${pr.body}`)) out.push("There's a note left in it.");
  if (pr.body.replace(/\s+/g, " ").length < 200) out.push("It's very short.");
  return out;
}

// ---------------------------------------------------------------- the mailbox it may use

/** The mailbox its owner allowed for sending by itself, or why there's none. */
export function allowedBox(a: Automation): (Box & { password: string }) | string {
  const kind = mailboxChoice();
  if (!kind) return "Choose where proposals are sent from first (Settings → Sending email).";
  if (!a.consent) return "Sending by itself hasn't been allowed for an address yet.";
  if (kind === "personal" && chosenBy() !== a.consent.user) return "Another member's own Gmail is chosen now. Only they can allow it.";
  const b = boxOf(kind, a.consent.user);
  if (!b?.password) return "The mailbox isn't connected any more (Settings → Sending email).";
  if (b.address !== a.consent.address) return `You allowed ${a.consent.address}, and ${b.address} is chosen now. Allow that one to go on.`;
  if (isWorkAddress(b.address)) return `${b.address} is a blocked (work) address.`;
  return b as Box & { password: string };
}

/** The mailbox to check against when nothing is sent by itself (review and trial runs). */
const checkBox = (): Box | null => {
  const kind = mailboxChoice();
  return kind ? boxOf(kind, kind === "personal" ? chosenBy() : (currentTenant()?.userId ?? 0)) : null;
};

// ---------------------------------------------------------------- changing it

export interface AutomationInput {
  mode: unknown;
  drafts?: unknown;
  sends?: unknown;
  minScore?: unknown;
  maxAgeHours?: unknown;
  start?: unknown;
  end?: unknown;
  weekdays?: boolean;
  /** the box beside "Send by itself" was ticked, for this address */
  allow?: string | null;
}

/** Ones it approved by itself that haven't gone: drafts again. */
function takeBackOwn(why: string): number {
  const rows = freelanceDb().prepare("SELECT proposal_id FROM proposal_sends WHERE state = 'scheduled' AND auto = 1").all() as { proposal_id: number }[];
  return rows.filter((r) => takeBack(r.proposal_id, why)).length;
}

/** The Automation page's form. Returns what to say. */
export function saveAutomation(input: AutomationInput): string {
  const was = getAutomation();
  if (!isAutoMode(input.mode)) throw new ProposalError("Pick how far it may go.");
  const mode = input.mode;
  if (mode !== "off") {
    const gaps = writingGaps();
    if (gaps.length) throw new ProposalError(`Fill in your profile first (${gaps.join(", ")}): nothing can be written without it.`);
    if (!aiReady()) throw new ProposalError("Connect this workspace's AI first (Settings).");
  }
  if (mode === "review" || mode === "dryrun" || mode === "auto") {
    const kind = mailboxChoice();
    const b = checkBox();
    if (!kind || !b?.password) throw new ProposalError("Choose and connect the address proposals are sent from first (Settings → Sending email): the checks need it.");
    if (isWorkAddress(b.address)) throw new ProposalError(`${b.address} is a blocked (work) address.`);
  }
  const next = tidyAutomation({ ...was, mode, drafts: input.drafts as number, sends: input.sends as number, minScore: input.minScore as number, maxAgeHours: input.maxAgeHours as number, start: input.start as number, end: input.end as number, weekdays: input.weekdays ?? was.weekdays });
  if (mode === "auto") {
    const b = checkBox()!;
    const me = currentTenant()?.userId ?? 0;
    if (b.kind === "personal" && chosenBy() !== me) throw new ProposalError("The Gmail chosen here belongs to another member: only they can let it send by itself.");
    const allowed = next.consent?.address === b.address && next.consent.user === me;
    if (!allowed) {
      if ((input.allow ?? "").toLowerCase() !== b.address) throw new ProposalError(`Tick the box that lets ColdDoor send from ${b.address} without asking you each time.`);
      next.consent = { address: b.address, user: me, at: new Date().toISOString() };
    }
  } else next.consent = null; // turning it back on asks again
  putAutomation(next);
  const back = mode === "auto" ? 0 : takeBackOwn("Sending by itself was switched off before this went.");
  wakeUp();
  touchWork(Date.now(), { soon: true });
  return `${AUTO_MODES[mode].label}: saved.${back ? ` ${back} that ${back === 1 ? "was" : "were"} planned by itself ${back === 1 ? "is a draft" : "are drafts"} again.` : ""}`;
}

/** Stops everything automatic here at once, or lets it go on. What's planned stays planned, and waits. */
export function stopWork(on: boolean): void {
  putAutomation({ stoppedAt: on ? new Date().toISOString() : null });
  touchWork(Date.now(), { soon: true });
}

// ---------------------------------------------------------------- the work

const dayStart = (at = Date.now()) => `${today(at)}T00:00:00.000Z`;
export const writtenToday = (): number => (freelanceDb().prepare("SELECT COUNT(*) AS n FROM proposals WHERE auto = 1 AND created_at >= ?").get(dayStart()) as { n: number }).n;
/** Sent or planned by itself on the day (UTC) of this moment; a trial run counts its own. */
function goingOn(t: number, trial: boolean): number {
  const from = dayStart(t);
  const to = new Date(Date.parse(from) + DAY).toISOString();
  return (
    freelanceDb()
      .prepare(`SELECT COUNT(*) AS n FROM proposal_sends WHERE auto = 1 AND ${trial ? "state = 'dryrun'" : "state NOT IN ('cancelled', 'failed', 'dryrun')"} AND COALESCE(sent_at, due_at) >= ? AND COALESCE(sent_at, due_at) < ?`)
      .get(from, to) as { n: number }
  ).n;
}

/** Listings good enough to write to: yours to take, fresh, and nothing written for them yet. Best first, then newest. None while they're still sorted by an older version's rules. */
export function candidates(a: Automation, limit = 60, at = Date.now()): Opportunity[] {
  if (!comparedByPresentRules()) return [];
  // until you've said where you work from, only a listing open to people anywhere is known to be open to you
  const me = whoIsLooking(new Date(at));
  const placed = me.from.length > 0 || getWorkSearch().places.length > 0;
  const rows = freelanceDb()
    .prepare(
      `SELECT o.id FROM opportunities o
        WHERE o.status IN ('new', 'saved') AND o.closed_at IS NULL AND o.can = 'yes' ${placed ? "" : "AND o.facts->>'$.anywhere' = 1 "}AND o.sure IN ('high', 'medium') AND o.score >= ?
          AND o.posted_at >= ? AND o.posted_at <= ? AND (o.expires_at IS NULL OR o.expires_at > ?)
          AND NOT EXISTS (SELECT 1 FROM proposals p WHERE p.opportunity_id = o.id) AND COALESCE(o.kind_set, o.class) NOT IN ('part_time', 'uncertain')
        ORDER BY o.score / 10 DESC, o.posted_at DESC, o.id LIMIT ?`,
    )
    .all(a.minScore, new Date(at - a.maxAgeHours * HOUR).toISOString(), new Date(at + HOUR).toISOString(), new Date(at).toISOString(), limit) as { id: number }[];
  return rows.map((r) => getOpportunity(r.id)).filter((o): o is Opportunity => o !== null);
}

type Verdict = { kind: "ready" } | { kind: "held" | "later"; why: string };

/** Every check there is, for one that was written by itself. */
async function judge(pr: Proposal, o: Opportunity, a: Automation, b: Box | null, log: RunLogger): Promise<Verdict> {
  const against = [...againstListing(o, a), ...againstText(pr)];
  if (against.length) return { kind: "held", why: against.join(" ") };
  if (pr.attach !== false && workFile()) {
    await tailorQueued("work", o.id);
    const file = pickFor("work", o.id);
    if (file.use === "wait") return { kind: "held", why: `It can't go by itself: ${file.why}` };
  }
  if (!b) return { kind: "held", why: "Choose where proposals are sent from first." };
  const mail = await checkEmail(pr.toEmail, "public");
  if (mail.unanswered) return { kind: "later", why: `${pr.toEmail}'s mail server couldn't be checked just now.` };
  if (!mail.sendable) return { kind: "held", why: `${pr.toEmail}: ${mail.reasons.join("; ")}.` };
  const no = await inTheWay(pr, b, log);
  if (no?.kind === "back") return { kind: "held", why: no.why };
  // Gmail's pause or a full day: it's planned around that. Gmail that can't be asked: next time.
  if (no && !b.pausedUntil && /asked/.test(no.why)) return { kind: "later", why: no.why };
  return { kind: "ready" };
}

export interface Worked {
  written: number;
  ready: number;
  held: number;
  planned: number;
  trial: number;
  sent: number;
  back: number;
  unsure: number;
  /** written, but a mail server or Gmail didn't answer: checked again on the next turn */
  later: number;
  /** new answers found, from people */
  answers: number;
  /** why it stopped early or did nothing, in words for its owner */
  note: string | null;
}
const nothing = (note: string | null = null): Worked => ({ written: 0, ready: 0, held: 0, planned: 0, trial: 0, sent: 0, back: 0, unsure: 0, later: 0, answers: 0, note });

const hoursOf = (a: Automation): Hours => ({ start: a.start, end: a.end, weekdays: a.weekdays });
/** Stopped by you or by ColdDoor's owner: asked before each thing it does, so a run at work hears it too. */
const halted = (): boolean => Boolean(stoppedForAll() || getAutomation().stoppedAt);

/**
 * One turn of this workspace's own work: settle what isn't sure, look for answers (and for what came
 * back) where that's allowed, send what's due, then write, check and plan. One process at a time; `until`: nothing new is begun after this.
 */
export async function workOn({ log = () => {}, until = Infinity, gapMs }: { log?: RunLogger; until?: number; gapMs?: () => number } = {}): Promise<Worked> {
  if (stoppedForAll()) return nothing("Everything automatic is stopped by ColdDoor's owner.");
  if (getAutomation().stoppedAt) {
    // looking for answers writes and sends nothing, so it goes on where you allowed it
    const read = await readDue(log);
    touchWork();
    return { ...nothing("Stopped here, by you."), answers: read?.answers ?? 0 };
  }
  const r = await oneAtATime("work", 12 * 60_000, () => turn(log, until, gapMs));
  return r ?? nothing("Another run is on it.");
}

async function turn(log: RunLogger, until: number, gapMs?: () => number): Promise<Worked> {
  const r = nothing();
  const a = getAutomation();
  const looked = await lookInSent(log);
  if (looked.went || looked.didnt) log(`Not sure from last time: ${looked.went} did go out, ${looked.didnt} didn't`);

  const read = await readDue(log); // before anything goes: a limit notice in there stops the mailbox
  if (read) {
    r.answers = read.answers;
    const n = [read.answers && `${read.answers} from people`, read.automatic && `${read.automatic} automatic`, read.unsure && `${read.unsure} to sort`, read.bounced && `${read.bounced} came back`, read.limited && `${read.limited} over Gmail's limit`].filter(Boolean);
    if (n.length) log(`Answers: ${n.join(", ")}`);
  }

  const box = a.mode === "auto" ? allowedBox(a) : null;
  const own = typeof box === "object" && box ? null : a.mode === "auto" ? (box as string) : "Sending by itself was switched off before this went.";
  // one it planned by itself goes only while its listing is still for you: preferences and posts change
  const still = (s: Send) => (s.opportunityId && getOpportunity(s.opportunityId)?.can !== "yes" ? notForYou(s.opportunityId) : null);
  const d = await sendDue({ log, until, gapMs, hours: (s: Send) => (s.auto ? hoursOf(a) : OFFICE_HOURS), may: (s: Send) => (s.auto ? (own ?? still(s)) : null), halted });
  Object.assign(r, { sent: d.sent, back: d.back, unsure: d.unsure });

  let idle = true;
  if (a.mode !== "off") {
    noteWorkDay({ runs: 1 });
    idle = await writeAndPlan(r, a, typeof box === "object" ? box : null, typeof box === "string" ? box : null, log, until);
  }
  touchWork(Date.now(), { idle });
  return r;
}

/** Returns whether there's nothing more to do before something new arrives. */
async function writeAndPlan(r: Worked, a: Automation, allowed: (Box & { password: string }) | null, whyNot: string | null, log: RunLogger, until: number): Promise<boolean> {
  const checks = a.mode !== "draft";
  const b = a.mode === "auto" && allowed ? allowed : checks ? checkBox() : null;
  if (whyNot) r.note = whyNot; // it goes on writing and checking; nothing is approved
  const since = a.consent?.at ?? "";

  const settle = async (pr: Proposal, o: Opportunity): Promise<void> => {
    if (!checks) return;
    const v = await judge(pr, o, a, b, log);
    if (v.kind === "later") return void r.later++;
    if (v.kind === "held") {
      holdProposal(pr.id, v.why);
      r.held++;
      noteWorkDay({ held: 1 });
      return;
    }
    if (a.mode === "auto" && allowed) {
      if (pr.createdAt < since) return holdProposal(pr.id, ""); // written before you allowed it: yours to approve
      try {
        await approve(pr.id, { when: "later", auto: { box: allowed, hours: hoursOf(a), fits: (t) => goingOn(t, false) < a.sends }, log });
        r.planned++;
      } catch (err) {
        if (!(err instanceof ProposalError)) throw err;
        holdProposal(pr.id, err.message);
        r.held++;
        noteWorkDay({ held: 1 });
      }
      return;
    }
    holdProposal(pr.id, ""); // passed every check
    r.ready++;
    if (a.mode === "dryrun" && b) {
      const plan = planTime(b, o, { hours: hoursOf(a), fits: (t) => goingOn(t, true) < a.sends });
      const f = fileFor(pr);
      insertSend({
        proposalId: pr.id, opportunityId: o.id, clientId: pr.clientId, channel: "email", state: "dryrun", auto: true, mailbox: b.kind, mailboxUser: b.userId, from: b.address, to: pr.toEmail,
        subject: pr.subject, body: pr.body, file: f && { ref: f.ref, name: f.name, hash: f.hash }, dueAt: plan?.at ?? null, dueWhy: plan?.why ?? "There was no free moment within three days.",
      });
      r.trial++;
      noteWorkDay({ trial: 1 });
    }
  };

  // ones it wrote before that couldn't be judged then (a mail server or Gmail didn't answer)
  if (checks) {
    const open = freelanceDb()
      .prepare("SELECT id FROM proposals WHERE auto = 1 AND status = 'draft' AND held IS NULL AND created_at > ? AND NOT EXISTS (SELECT 1 FROM proposal_sends s WHERE s.proposal_id = proposals.id) ORDER BY id LIMIT 20")
      .all(new Date(Date.now() - 7 * DAY).toISOString()) as { id: number }[];
    for (const x of open) {
      if (Date.now() > until || halted()) return false;
      const pr = getProposal(x.id);
      const o = pr?.opportunityId ? getOpportunity(pr.opportunityId) : null;
      if (pr && o) await settle(pr, o);
    }
  }

  const want = a.drafts - writtenToday();
  if (want <= 0) return true;
  const nap = resting();
  if (nap) {
    r.note = nap.why;
    return true;
  }
  if (!aiReady()) {
    r.note = "This workspace's AI isn't connected, so nothing was written.";
    return true;
  }
  const gaps = writingGaps();
  if (gaps.length) {
    r.note = `Your profile is missing ${gaps.join(", ")}, so nothing was written.`;
    return true;
  }
  // sending by itself, or trying that out: only ones that could go by themselves are worth its day
  const strict = a.mode === "auto" || a.mode === "dryrun";
  byPresentRules();
  const all = candidates(a);
  const list = strict ? all.filter((o) => !againstListing(o, a).length) : all;
  noteWorkDay({ fits: list.length ? 1 : 0 });
  for (const o of list.slice(0, want)) {
    if (Date.now() > until || halted()) return false;
    let pr: Proposal;
    try {
      pr = await writeProposal(o.id, { auto: true });
    } catch (err) {
      if (err instanceof ProposalError) {
        r.note = err.message;
        return true;
      }
      const why = err instanceof Error ? err.message.replace(/\s+/g, " ").slice(0, 200) : "no answer";
      r.note = `The AI couldn't write just now: ${why}`;
      rest(r.note, Date.now() + (err instanceof QuotaError ? 3 : 1) * HOUR);
      return true;
    }
    r.written++;
    noteWorkDay({ drafted: 1 });
    if (halted()) return false; // it's checked, and planned, once this goes on
    await settle(pr, o);
  }
  return list.length <= want;
}

/** Approves everything that passed its checks and waits for your OK: each goes at its own good time. */
export async function approveReady(): Promise<{ planned: number; problem: string | null }> {
  const rows = freelanceDb().prepare("SELECT id FROM proposals WHERE status = 'draft' AND held = '' ORDER BY id LIMIT 25").all() as { id: number }[];
  let planned = 0;
  let problem: string | null = null;
  if (rows.length) readyBox(); // no mailbox: that's said once, and they stay ready
  for (const x of rows) {
    try {
      await approve(x.id, { when: "later" });
      planned++;
    } catch (err) {
      if (!(err instanceof ProposalError)) throw err;
      problem = err.message;
      holdProposal(x.id, err.message);
    }
  }
  return { planned, problem };
}

/** What waits: for your OK, for its time, and for an answer to whether it went out. */
export function waitingCounts(): { ready: number; planned: number; unsure: number } {
  const r = freelanceDb()
    .prepare(
      `SELECT (SELECT COUNT(*) FROM proposals p WHERE status = 'draft' AND held = '' AND NOT EXISTS (SELECT 1 FROM proposal_sends s WHERE s.proposal_id = p.id AND s.state IN ('scheduled', 'sending', 'unknown'))) AS ready,
              (SELECT COUNT(*) FROM proposal_sends WHERE state IN ('scheduled', 'sending')) AS planned, (SELECT COUNT(*) FROM proposal_sends WHERE state = 'unknown') AS unsure`,
    )
    .get() as { ready: number; planned: number; unsure: number };
  return { ready: Number(r.ready), planned: Number(r.planned), unsure: Number(r.unsure) };
}
