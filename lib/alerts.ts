import { db, now, parseJson } from "./db";
import { siteUrl } from "./hosted";
import { getText } from "./http";
import { askOf, forJobSearch, wantsPlace, wantsTitle } from "./relevance/asking";
import { unpackReading, whoLooks } from "./relevance/regular";
import { boardsIn, fetchBoard, readBoard, type Provider } from "./ingest/ats";
import type { RunLogger } from "./runner";
import { discoveryStale } from "./scheduler";
import { getSecret, setSecret } from "./secrets";
import { COMPANY_BOARDS, wantedSql, whyOut } from "./freshness";
import { deleteSetting, putSetting, setting } from "./settings";
import { markNewsSent, newsToSend, watchedCompanies } from "./companies/watch";
import { Told } from "./told";
import type { JobRow } from "./types";

/**
 * Job alerts on Telegram, for the companies you watch (and, if you like, every new role
 * ColdDoor finds), filtered by title, seniority, place and years of experience.
 *
 * - Companies you watch: added by a careers-page or job-board link, or by name (ColdDoor finds
 *   the board on Greenhouse, Lever, Ashby or Workable). Their boards are read in every hourly
 *   refresh (scripts/refresh-all.ts) and when you press Check now, with the same reader as the
 *   rest of ColdDoor (lib/ingest/ats.ts).
 * - Only roles that are for you by your preferences (lib/relevance/judge.ts) are sent; one to check
 *   first is sent only for a company you watch, and says what to check.
 * - Each matching role is sent once (job_alerts); the same role in several cities is one alert.
 *   A board that fails three runs in a row gets one warning.
 * - Telegram: your own bot (made with @BotFather); its token is stored encrypted like your other
 *   keys, the chat id as a setting.
 */

export class AlertError extends Told {}

// ---------------------------------------------------------------- your settings

export interface AlertPrefs {
  on: boolean;
  /** new roles at the companies you watch */
  watched: boolean;
  /** new roles anywhere ColdDoor looks (from `since` on: no flood of old ones) */
  everywhere: boolean;
  since: string;
  /** title words, comma-separated: any one must be in the title (empty: any role ColdDoor keeps) */
  include: string;
  exclude: string;
  skipJunior: boolean;
  skipSenior: boolean;
  /** "India" means any Indian city; "Remote" any remote role that may be for you; anything else is matched as written */
  places: string;
  minYears: number;
  maxYears: number;
  /** still alert when the post doesn't say how many years */
  allowUnknown: boolean;
  /** when you add a company, alert its matching roles that are already open */
  backfill: boolean;
  perRun: number;
}

export const DEFAULT_ALERTS: AlertPrefs = {
  on: true,
  watched: true,
  everywhere: false,
  since: "",
  include: "",
  exclude: "",
  skipJunior: true,
  skipSenior: true,
  places: "", // whether a role is open to you is decided before this (lib/relevance)
  minYears: 1,
  maxYears: 4,
  allowUnknown: true,
  backfill: true,
  perRun: 25,
};

export function alertPrefs(): AlertPrefs {
  return { ...DEFAULT_ALERTS, ...parseJson<Partial<AlertPrefs>>(setting("job_alerts"), {}) };
}

export function saveAlertPrefs(next: AlertPrefs): void {
  const before = alertPrefs();
  // "everywhere" counts from the moment it's switched on, so it doesn't send every role ColdDoor has
  const since = next.everywhere ? (before.everywhere && before.since ? before.since : now()) : "";
  putSetting("job_alerts", JSON.stringify({ ...next, since }));
}

// ---------------------------------------------------------------- reading a post

const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const YEARS = /(?<![\d.])(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\s*(\+|plus)?\s*(?:(?:-|–|—|to)\s*(\d{1,2}))?\s*\+?\s*(?:years?|yrs?)\b/gi;
/** a mention marked as optional doesn't count */
const OPTIONAL = /prefer|nice[\s-]to[\s-]have|bonus|\ba\s+plus\b|desirable|good[\s-]to[\s-]have|added\s+advantage|ideally/i;
/** the sentence must be about work, not "founded 5 years ago" */
const ABOUT_WORK = /experience|\bexp\b|professional|industry|hands[\s-]on|working|development|engineering|building|coding|programming|\bin\s+(software|web|backend|frontend|full)/i;

export interface YearsAsked {
  min: number;
  /** Infinity for "3+ years" */
  max: number;
}

/** The years of experience a post asks for: the strictest required mention, or null if it doesn't say. */
export function yearsAsked(text: string | null | undefined): YearsAsked | null {
  if (!text) return null;
  let min = -1;
  let max = -1;
  // sentences (a full stop between digits, as in "2.5 years", isn't the end of one)
  for (const part of text.split(/(?<!\d)\.(?!\d)|[\n;•|]+/)) {
    if (OPTIONAL.test(part) || !ABOUT_WORK.test(part)) continue;
    for (const m of part.matchAll(YEARS)) {
      const lo = NUMBER_WORDS[m[1].toLowerCase()] ?? Number(m[1]);
      let hi = m[3] ? Number(m[3]) : Infinity; // "3 years" and "3+ years" both mean at least 3
      if (!Number.isFinite(lo) || lo > 30 || (Number.isFinite(hi) && hi > 40)) continue;
      if (hi < lo) hi = lo;
      min = Math.max(min, lo);
      max = Math.max(max, hi);
    }
  }
  return min < 0 ? null : { min, max };
}

export const yearsLabel = (y: YearsAsked | null): string =>
  !y ? "not stated" : y.max === Infinity ? `${y.min}+ years` : y.min === y.max ? `${y.min} years` : `${y.min}–${y.max} years`;

const JUNIOR = /\b(intern|internship|trainee|graduate|fresher|apprentice|junior|jr|entry[\s-]?level|new[\s-]grad|campus)\b/i;
const SENIOR = /\b(senior|sr|lead|principal|staff|distinguished|director|head[\s-]of|vp|vice[\s-]president|manager|architect|fellow)\b/i;
const INDIA_PLACES =
  /\b(india|bengaluru|bangalore|hyderabad|pune|gurugram|gurgaon|chennai|noida|mumbai|delhi|ncr|kolkata|ahmedabad|jaipur|kochi|indore|chandigarh|coimbatore|thiruvananthapuram|trivandrum)\b/i;
const REMOTE = /remote|anywhere|worldwide|work from home|\bwfh\b/i;
const list = (s: string) =>
  s
    .split(/[,\n]/)
    .map((w) => w.trim())
    .filter(Boolean);
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** "full stack" also finds "Full-Stack"; whole words only ("ai" isn't found in "maintain") */
const flat = (s: string) => s.toLowerCase().replace(/[-_/]+/g, " ");
const has = (text: string, word: string) => new RegExp(`(^|[^a-z0-9+#])${escapeRe(flat(word.trim()))}($|[^a-z0-9+#])`, "i").test(flat(text));

export interface AlertJob {
  id: number;
  title: string | null;
  location: string | null;
  remote: string | null;
  text: string | null;
  experience: string | null;
}

/** Whether a role passes your filters, and what matched. */
export function matchJob(j: AlertJob, p: AlertPrefs): { ok: boolean; why: string; matched: string | null; years: YearsAsked | null } {
  const title = j.title ?? "";
  const no = (why: string) => ({ ok: false, why, matched: null, years: null });
  const include = list(p.include);
  const matched = include.length ? (include.find((w) => has(title, w)) ?? null) : null;
  if (include.length && !matched) return no("title");
  if (list(p.exclude).some((w) => has(title, w))) return no("excluded word");
  if (p.skipJunior && JUNIOR.test(title)) return no("junior title");
  if (p.skipSenior && SENIOR.test(title)) return no("senior title");
  const places = list(p.places);
  if (places.length) {
    const where = `${j.location ?? ""} ${j.remote ?? ""}`;
    const inPlace = places.some((w) => {
      const t = w.toLowerCase();
      if (t === "india") return INDIA_PLACES.test(where);
      if (t === "remote") return Boolean(j.remote) || REMOTE.test(where); // whether it's open to you was decided before this
      return has(where, w);
    });
    if (!inPlace) return no("place");
  }
  const years = yearsAsked(j.text) ?? yearsAsked(j.experience ? `${j.experience} experience` : null);
  if (!years && !p.allowUnknown) return no("years not stated");
  if (years && (years.min > p.maxYears || years.max < p.minYears)) return no("years");
  return { ok: true, why: "", matched, years };
}

// ---------------------------------------------------------------- Telegram

const TOKEN = /^\d{5,15}:[A-Za-z0-9_-]{30,60}$/;

class TelegramError extends AlertError {
  constructor(
    message: string,
    readonly retryAfter?: number,
  ) {
    super(message);
  }
}

async function tg<T>(token: string, method: string, body?: Record<string, unknown>): Promise<T> {
  const base = process.env.TELEGRAM_API_BASE?.trim() || "https://api.telegram.org"; // env only for local tests
  const r = await fetch(`${base}/bot${token}/${method}`, {
    method: body ? "POST" : "GET",
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20_000),
  }).catch(() => null);
  if (!r) throw new TelegramError("Couldn't reach Telegram just now.");
  const j = (await r.json().catch(() => ({}))) as { ok?: boolean; result?: T; description?: string; parameters?: { retry_after?: number } };
  if (!j.ok) throw new TelegramError(`Telegram said: ${j.description ?? `HTTP ${r.status}`}`, j.parameters?.retry_after);
  return j.result as T;
}

export function telegramStatus(): { connected: boolean; bot: string | null; chatId: string | null } {
  const token = getSecret("telegram_bot_token");
  return { connected: Boolean(token && setting("telegram_chat_id")), bot: token ? setting("telegram_bot") : null, chatId: setting("telegram_chat_id") };
}

/** Checks the bot token with Telegram and keeps it; then looks for your chat (you message the bot first). */
export async function connectTelegram(rawToken: string): Promise<string> {
  const token = rawToken.trim();
  if (!TOKEN.test(token)) throw new AlertError("That doesn't look like a bot token (numbers, a colon, then about 35 letters and digits).");
  const me = await tg<{ username?: string }>(token, "getMe");
  setSecret("telegram_bot_token", token);
  putSetting("telegram_bot", me.username ?? "your bot");
  deleteSetting("telegram_chat_id");
  const chat = await findTelegramChat();
  return chat
    ? `Connected to @${me.username}. A test alert is on its way to your Telegram.`
    : `Bot @${me.username} saved. Now open Telegram, send it any message (for example "hi"), then press Find my chat.`;
}

/** The chat to send to: the latest one that messaged the bot. Sends a test message when found. */
export async function findTelegramChat(): Promise<string | null> {
  const token = getSecret("telegram_bot_token");
  if (!token) throw new AlertError("Connect your bot first.");
  const updates = await tg<{ message?: { chat?: { id?: number; type?: string } } }[]>(token, "getUpdates", { limit: 50, allowed_updates: ["message"] });
  const chats = updates.map((u) => u.message?.chat).filter((c): c is { id: number; type?: string } => typeof c?.id === "number");
  const chat = [...chats].reverse().find((c) => c.type === "private") ?? chats.at(-1);
  if (!chat) return null;
  putSetting("telegram_chat_id", String(chat.id));
  await sendTelegram("✅ ColdDoor is connected. New jobs that match your alert filters will arrive here.");
  return String(chat.id);
}

export function disconnectTelegram(): void {
  setSecret("telegram_bot_token", null);
  deleteSetting("telegram_bot");
  deleteSetting("telegram_chat_id");
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function sendTelegram(html: string): Promise<void> {
  const token = getSecret("telegram_bot_token");
  const chat = setting("telegram_chat_id");
  if (!token || !chat) throw new AlertError("Telegram isn't connected.");
  const body = { chat_id: chat, text: html, parse_mode: "HTML", disable_web_page_preview: true };
  try {
    await tg(token, "sendMessage", body);
  } catch (err) {
    // too many at once: Telegram says how long to wait; once
    if (err instanceof TelegramError && err.retryAfter && err.retryAfter <= 60) {
      await sleep(err.retryAfter * 1000 + 500);
      await tg(token, "sendMessage", body);
    } else throw err;
  }
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// ---------------------------------------------------------------- companies you watch

/** Boards ColdDoor doesn't read: their robots.txt forbids it (checked 13 Dec 2026). */
const NOT_READ: Provider[] = ["smartrecruiters", "personio"];
const NAME_PROVIDERS: Provider[] = ["greenhouse", "lever", "ashby", "workable"];
const PROVIDER_NAMES: Partial<Record<Provider, string>> = { greenhouse: "Greenhouse", lever: "Lever", ashby: "Ashby", workable: "Workable", workday: "Workday" };
export const providerName = (p: string) => PROVIDER_NAMES[p as Provider] ?? p.charAt(0).toUpperCase() + p.slice(1);

export interface WatchedBoard {
  id: number;
  provider: Provider;
  slug: string;
  name: string | null;
  url: string | null;
  added_at: string;
  checked_at: string | null;
  status: number | null;
  fails: number;
  fail_notified: number;
  total: number | null;
  kept: number | null;
}

export const boardKey = (b: { provider: string; slug: string }) => `${b.provider}:${b.slug.toLowerCase()}`;

export function listWatched(): WatchedBoard[] {
  return db().prepare("SELECT * FROM watched_boards ORDER BY added_at DESC").all() as WatchedBoard[];
}

function slugGuesses(name: string): string[] {
  const words = name
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/[\s-]+/)
    .filter(Boolean);
  const core = words.filter((w, i) => i === 0 || !/^(inc|llc|ltd|limited|labs?|technologies|technology|tech|hq|io|app|pvt|private|corp|co)$/.test(w));
  return [...new Set([words.join(""), words.join("-"), core.join(""), core.join("-")])].filter((s) => s.length >= 2).slice(0, 4);
}

/** Finds a company's job board from a link (board or careers page) or its name; checks it answers. */
export async function detectBoard(
  input: string,
): Promise<{ provider: Provider; slug: string; name: string | null; total: number; relevant: number; url: string | null }> {
  const text = input.trim();
  if (!text) throw new AlertError("Paste a careers page or job board link, or type a company name.");
  const isLink = /^(https?:\/\/)?[\w-]+(\.[\w-]+)+(\/|$)/i.test(text) && !/\s/.test(text);
  let found = boardsIn(text);
  if (!found.length && isLink) {
    // a company's own careers page: look for the job board it uses
    const page = await getText(/^https?:\/\//i.test(text) ? text : `https://${text}`, { timeoutMs: 15_000, maxBytes: 1_500_000 });
    if (!page.ok) throw new AlertError("That page didn't open. Paste the link of the job board itself (Greenhouse, Lever, Ashby, Workday…).");
    found = boardsIn(`${page.finalUrl} ${page.text}`);
    if (!found.length) throw new AlertError("No job board ColdDoor can read was found on that page. Paste the link of the board itself, or the company's name.");
  }
  const ask = forJobSearch(askOf([whoLooks()]));
  const tryBoard = async (b: { provider: Provider; slug: string }) => {
    const r = await fetchBoard(b.provider, b.slug).catch(() => null);
    if (!r || r.status !== 200 || !r.jobs.length) return null;
    // the work you look for, open to you or not saying, whatever its age
    const relevant = r.jobs.filter((j) => j.title && wantsTitle(j.title, ask) && wantsPlace(j, ask).keep).length;
    return { ...b, name: r.company, total: r.jobs.length, relevant, url: isLink ? text : null };
  };
  if (found.length) {
    const readable = found.filter((b) => !NOT_READ.includes(b.provider));
    if (!readable.length) throw new AlertError(`That company uses ${providerName(found[0].provider)}, which doesn't allow automated reading, so ColdDoor can't watch it.`);
    for (const b of readable) {
      const ok = await tryBoard(b);
      if (ok) return ok;
    }
    throw new AlertError(`Found a ${providerName(readable[0].provider)} board (${readable[0].slug}), but it lists no openings or didn't answer. Check the link.`);
  }
  // a name: a board ColdDoor already reads for that company, else common spellings on four platforms
  const readable = COMPANY_BOARDS.filter((s) => s !== "careers" && !NOT_READ.includes(s as Provider));
  const known = db()
    .prepare(
      `SELECT j.board FROM jobs j JOIN companies c ON c.id = j.company_id
       WHERE lower(c.name) = lower(?) AND j.board LIKE '%:%' AND j.board NOT LIKE 'stapply:%' AND j.source IN (${readable.map(() => "?").join(",")})
       ORDER BY j.last_seen_at DESC LIMIT 1`,
    )
    .get(text, ...readable) as { board: string } | undefined;
  if (known) {
    const [provider, ...rest] = known.board.split(":");
    const ok = await tryBoard({ provider: provider as Provider, slug: rest.join(":") });
    if (ok) return { ...ok, name: ok.name ?? text };
  }
  for (const provider of NAME_PROVIDERS) {
    for (const slug of slugGuesses(text)) {
      const ok = await tryBoard({ provider, slug });
      if (ok) return { ...ok, name: ok.name ?? text };
    }
  }
  throw new AlertError(`Couldn't find ${text} on Greenhouse, Lever, Ashby or Workable. Paste the link of its careers page or job board instead.`);
}

/** Reads watched boards now into this database (Check now, adding a company). */
export async function readWatched(
  boards: WatchedBoard[],
  log: RunLogger = () => {},
  { budgetMs = Infinity }: { budgetMs?: number } = {},
): Promise<Map<string, { status: number; total: number; kept: number }>> {
  const out = new Map<string, { status: number; total: number; kept: number }>();
  const cache = new Map<string, number>();
  const started = Date.now();
  for (const b of boards) {
    if (Date.now() - started > budgetMs) break; // the rest are read by the hourly run
    const r = await readBoard({ provider: b.provider, slug: b.slug, companyId: null, name: b.name }, { maxAgeDays: 60, companyCache: cache }).catch(() => null);
    out.set(boardKey(b), { status: r?.status ?? 0, total: r?.total ?? 0, kept: r?.kept ?? 0 });
    log(`  ${b.name ?? b.slug}: ${r?.status === 200 ? `${r.kept} matching roles of ${r.total}` : "didn't answer"}`);
  }
  return out;
}

/** Notes how each watched board's latest read went (a run of failures gets one warning). */
export function recordBoardChecks(results: Map<string, { status: number; total: number; kept: number }>): void {
  const conn = db();
  for (const b of listWatched()) {
    const r = results.get(boardKey(b));
    if (!r) continue;
    if (r.status === 200)
      conn.prepare("UPDATE watched_boards SET checked_at = ?, status = 200, fails = 0, fail_notified = 0, total = ?, kept = ? WHERE id = ?").run(now(), r.total, r.kept, b.id);
    else conn.prepare("UPDATE watched_boards SET checked_at = ?, status = ?, fails = fails + 1 WHERE id = ?").run(now(), r.status, b.id);
  }
}

export async function addWatched(input: string): Promise<string> {
  const found = await detectBoard(input);
  const conn = db();
  const exists = conn.prepare("SELECT id FROM watched_boards WHERE provider = ? AND lower(slug) = lower(?)").get(found.provider, found.slug);
  if (exists) return `You already watch ${found.name ?? found.slug}.`;
  if ((conn.prepare("SELECT COUNT(*) AS n FROM watched_boards").get() as { n: number }).n >= 100) throw new AlertError("You can watch up to 100 companies.");
  const id = Number(
    conn
      .prepare("INSERT INTO watched_boards (provider, slug, name, url, added_at) VALUES (?, ?, ?, ?, ?)")
      .run(found.provider, found.slug, found.name, found.url, now()).lastInsertRowid,
  );
  const row = conn.prepare("SELECT * FROM watched_boards WHERE id = ?").get(id) as WatchedBoard;
  const results = await readWatched([row]);
  recordBoardChecks(results);
  const r = results.get(boardKey(row));
  if (!found.name) {
    // some boards don't say the company's name: the one stored with its roles, else the slug tidied up
    const named = conn.prepare("SELECT c.name FROM jobs j JOIN companies c ON c.id = j.company_id WHERE j.board = ? LIMIT 1").get(boardKey(row)) as { name: string } | undefined;
    found.name = named?.name ?? found.slug.split("|")[0].replace(/[-_]+/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase());
    conn.prepare("UPDATE watched_boards SET name = ? WHERE id = ?").run(found.name, id);
  }
  // not alerting about what's already open: mark it as seen
  if (!alertPrefs().backfill)
    conn
      .prepare(`INSERT OR IGNORE INTO job_alerts (job_id, status, sent_at) SELECT id, 'baseline', ? FROM jobs WHERE board = ? AND closed_at IS NULL`)
      .run(now(), boardKey(row));
  const where = `${providerName(found.provider)} board`;
  if (r?.status !== 200) return `Watching ${found.name} (${where}). It didn't answer just now; ColdDoor tries again with the next check.`;
  const old = found.relevant - r.kept;
  return `Watching ${found.name} (${where}): ${r.total} openings, ${r.kept} recent one${r.kept === 1 ? "" : "s"} that may be for you${
    old > 0 ? ` (${old} more are listed but were posted over 60 days ago, so they're left out)` : ""
  }. New ones are sent as they appear.`;
}

export function removeWatched(id: number): void {
  db().prepare("DELETE FROM watched_boards WHERE id = ?").run(id);
}

// ---------------------------------------------------------------- the alert run

interface Candidate extends AlertJob {
  company: string;
  company_id: number;
  url: string | null;
  apply_url: string | null;
  posted_at: string | null;
  created_at: string;
  board: string | null;
  company_key: string;
  source: string;
  verdict: JobRow["verdict"];
  verdict_why: string | null;
  reading: string | null;
}

/**
 * Is this role one to call somebody for? One that's for them; or, from a company they watch, one to check
 * first, unless it's remote with only a town elsewhere named ("Remote - Toronto"), which is hardly ever
 * open to them. That one is on the lists, with what to ask.
 */
export const worthTelling = (r: Pick<Candidate, "verdict" | "reading">, watched: boolean): boolean => r.verdict === "fit" || (r.verdict === "review" && watched && !unpackReading(r.reading)?.open.town);

const normTitle = (t: string | null) =>
  (t ?? "")
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, " ")
    .replace(/\s+[-–|,]\s+[^-–|,]*(india|bengaluru|bangalore|hyderabad|pune|mumbai|delhi|gurugram|gurgaon|chennai|noida|remote)[^-–|,]*$/i, "")
    .replace(/\s+/g, " ")
    .trim();

function format(group: Candidate[], m: ReturnType<typeof matchJob>, watched: boolean): string {
  const j = group[0];
  const places = [...new Set(group.flatMap((g) => (g.location || g.remote || "").split(/\s*[;|]\s*/)).map((s) => s.trim()).filter(Boolean))];
  const where = places.length ? (places.length > 4 ? `${places.slice(0, 4).join(", ")} +${places.length - 4} more` : places.join(", ")) : "Not stated";
  const posted = j.posted_at ? new Date(j.posted_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }) : "new";
  const why = watched ? "a company you watch" : m.matched ? `matched “${m.matched}”` : "matches your filters";
  const apply = j.apply_url || j.url;
  return [
    `<b>${esc(j.company)}</b>`,
    esc(j.title ?? "A new role"),
    `Where: ${esc(where)}`,
    `Experience: ${esc(yearsLabel(m.years))}`,
    `Posted: ${esc(posted)} · ${esc(providerName(j.source))} · ${esc(why)}`,
    j.verdict === "review" && whyOut(j) ? `Check first: ${esc(whyOut(j))}` : "",
    [apply ? `<a href="${esc(apply)}">Apply</a>` : "", `<a href="${siteUrl()}/jobs/${j.id}">Open in ColdDoor</a>`].filter(Boolean).join(" · "),
  ]
    .filter(Boolean)
    .join("\n");
}

/** Sends the alerts that are due: new matching roles, and warnings about boards that keep failing. */
export async function runJobAlerts(log: RunLogger = () => {}): Promise<{ sent: number; waiting: number; note: string }> {
  const none = { sent: 0, waiting: 0, note: "" };
  const p = alertPrefs();
  if (!p.on || !telegramStatus().connected) return none;
  const conn = db();
  const watched = listWatched();
  let sent = 0;
  try {
    for (const b of watched.filter((w) => w.fails >= 3 && !w.fail_notified)) {
      await sendTelegram(
        `⚠️ ColdDoor couldn't read <b>${esc(b.name ?? b.slug)}</b>'s ${esc(providerName(b.provider))} board ${b.fails} times in a row. The company may have moved its jobs: check it on the Job alerts page.`,
      );
      conn.prepare("UPDATE watched_boards SET fail_notified = 1 WHERE id = ?").run(b.id);
    }
  } catch (err) {
    return { ...none, note: err instanceof Error ? err.message : String(err) };
  }
  // what changed at the companies they watch: one message for all of it, once
  const news = p.watched ? newsToSend() : [];
  if (news.length) {
    try {
      await sendTelegram([`<b>Companies you watch</b>`, ...news.map((n) => `• <b>${esc(n.name)}</b> ${esc(n.say)}${n.quote ? `: “${esc(n.quote)}”` : ""}${n.url ? ` (<a href="${esc(n.url)}">listing</a>)` : ""}`), `<a href="${siteUrl()}/companies">Open in ColdDoor</a>`].join("\n"));
      markNewsSent(news.map((n) => n.id));
    } catch (err) {
      return { ...none, note: err instanceof Error ? err.message : String(err) };
    }
  }
  const where: string[] = [];
  const args: string[] = [];
  const keys = new Set(watched.map(boardKey));
  if (p.watched && keys.size) {
    where.push(`j.board IN (${[...keys].map(() => "?").join(",")})`);
    args.push(...keys);
  }
  // …and the companies picked in the directory, whichever source their roles come from
  const picked = p.watched ? watchedCompanies() : [];
  const mine = new Set(picked.map((c) => c.key));
  if (mine.size) {
    where.push(`(c."key" IN (${[...mine].map(() => "?").join(",")}) AND j.created_at >= ?)`);
    args.push(...mine, picked.reduce((a, c) => (c.added_at < a ? c.added_at : a), picked[0].added_at));
  }
  if (p.everywhere && p.since) {
    // what came with the open list may be weeks old the day it's first seen here: only what was posted in these days is news
    where.push("(j.created_at >= ? AND (COALESCE(j.board, '') NOT LIKE 'stapply:%' OR j.posted_at >= ?))");
    const from = p.since > new Date(Date.now() - 3 * 86_400_000).toISOString() ? p.since : new Date(Date.now() - 3 * 86_400_000).toISOString();
    args.push(from, from);
  }
  if (!where.length) return none;
  const rows = conn
    .prepare(
      `SELECT j.id, j.title, j.location, j.remote, j.text, j.experience, j.url, j.apply_url, j.posted_at, j.created_at, j.board, j.source, j.company_id, j.verdict, j.verdict_why, j.reading, c.name AS company, c."key" AS company_key
       FROM jobs j JOIN companies c ON c.id = j.company_id
       WHERE j.closed_at IS NULL AND c.status != 'skipped' AND ${wantedSql("j")} AND (${where.join(" OR ")})
         AND NOT EXISTS (SELECT 1 FROM job_alerts a WHERE a.job_id = j.id)
         AND NOT EXISTS (SELECT 1 FROM job_marks m WHERE m.job_id = j.id AND m.status IN ('hidden', 'applied'))
       ORDER BY julianday(j.posted_at) IS NULL, julianday(j.posted_at) DESC, j.created_at DESC LIMIT 2000`,
    )
    .all(...args) as Candidate[];
  const isWatched = (r: Candidate) => Boolean((r.board && keys.has(r.board)) || mine.has(r.company_key));
  // the same role in several cities is one alert
  const groups = new Map<string, { jobs: Candidate[]; m: ReturnType<typeof matchJob> }>();
  for (const r of rows) {
    if (!worthTelling(r, isWatched(r))) continue; // one to check first says so in the message
    const m = matchJob(r, p);
    if (!m.ok) continue;
    const key = `${r.company_id}|${normTitle(r.title)}`;
    const g = groups.get(key);
    if (g) g.jobs.push(r);
    else groups.set(key, { jobs: [r], m });
  }
  const due = [...groups.values()].slice(0, Math.max(1, Math.min(50, p.perRun)));
  let error = "";
  for (const g of due) {
    try {
      await sendTelegram(format(g.jobs, g.m, isWatched(g.jobs[0])));
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
      break;
    }
    const at = now();
    for (const j of g.jobs) conn.prepare("INSERT OR IGNORE INTO job_alerts (job_id, status, sent_at) VALUES (?, 'sent', ?)").run(j.id, at);
    sent++;
    log(`  Alert: ${g.jobs[0].company} · ${g.jobs[0].title}`);
    await sleep(1100); // Telegram: about one message a second to one chat
  }
  const waiting = groups.size - sent;
  const note = [sent ? `${sent} job alert${sent === 1 ? "" : "s"} sent to Telegram` : "", waiting > 0 && !error ? `${waiting} more next time` : "", error]
    .filter(Boolean)
    .join("; ");
  if (note) log(note);
  return { sent, waiting, note };
}

/** Once a day, for whoever connected Telegram: the job search has found nothing for hours because it isn't running. */
export async function tellIfStale(at = Date.now()): Promise<boolean> {
  if (!telegramStatus().connected) return false;
  const since = discoveryStale("jobs", at);
  if (!since || at - Date.parse(setting("stale_told_at") ?? "") < 20 * 3_600_000) return false;
  putSetting("stale_told_at", new Date(at).toISOString()); // before sending: better one too few than one an hour
  const hours = Math.round((at - Date.parse(since)) / 3_600_000);
  await sendTelegram(`⚠️ ColdDoor hasn't looked for new jobs for ${hours} hours. <a href="${siteUrl()}/health">See Health</a> for what's wrong.`);
  return true;
}

/** Recent alerts, for the Job alerts page. */
export function recentAlerts(limit = 30): { job_id: number; sent_at: string; title: string | null; company: string; apply: string | null }[] {
  return db()
    .prepare(
      `SELECT a.job_id, a.sent_at, j.title, c.name AS company, COALESCE(j.apply_url, j.url) AS apply
       FROM job_alerts a JOIN jobs j ON j.id = a.job_id JOIN companies c ON c.id = j.company_id
       WHERE a.status = 'sent' ORDER BY a.sent_at DESC, a.job_id DESC LIMIT ?`,
    )
    .all(limit) as { job_id: number; sent_at: string; title: string | null; company: string; apply: string | null }[];
}
