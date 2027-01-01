import { enrichCompanies } from "../contacts";
import { db } from "../db";
import { sourceCode } from "../freelance/fetch";
import { ALL_SOURCES, SOURCE_NAMES, ycPagesAllowed, type BoardId, type Source } from "./names";
import type { RunLogger } from "../runner";
import { askOf, collectingFor, forJobSearch } from "../relevance/asking";
import { whoLooks } from "../relevance/regular";
import { rescoreAll } from "../score";
import { getSettings } from "../settings";
import { collectCompanyBoards, scanCompanySites } from "./ats";
import { collectApis } from "./apis";
import { collectBoards } from "./boards";
import { collectDirectory } from "./directory";
import type { SourceOutcome } from "./found";
import { collectFunding } from "./funding";
import { collectOpenList } from "./open-list";
import { collectHackerNews } from "./hn";
import { collectJobAds } from "./hn-jobs";
import { mergeDuplicateCompanies } from "./store";
import { closeUnchecked, collectYc } from "./yc";

export type { SourceOutcome } from "./found";

export interface Collecting {
  catalog?: boolean;
  /** how each source's read went, and each board's own */
  onSource?: (r: SourceOutcome) => void;
  /** the remote boards and job APIs that are due (all of them unless told) */
  boards?: BoardId[];
  /** read long lists all the way down, not just what's new */
  deep?: boolean;
  lastRead?: (id: BoardId) => number | null;
}

/**
 * Pull fresh postings, score them, then look for founder emails at the best matches. With `onSource`
 * (the scheduled refresh) one source's trouble doesn't stop the others: it's noted and they go on.
 */
export function refreshStartups(log: RunLogger, sources: Source[] = ALL_SOURCES, how: Collecting = {}): Promise<string> {
  // with accounts, whoever runs the refresh says what everybody looks for (lib/refresh.ts); else it's this one person
  return how.catalog ? collect(log, sources, how) : collectingFor(forJobSearch(askOf([whoLooks()])), () => collect(log, sources, how));
}

async function collect(log: RunLogger, sources: Source[], { catalog = false, onSource, boards, deep, lastRead }: Collecting): Promise<string> {
  const s = getSettings();
  const parts: string[] = [];
  let read = 0;
  /** `work` says how much it read, or null when nothing of it answered */
  const step = async (source: Source, work: () => Promise<number | null>) => {
    if (!sources.includes(source) || (source === "yc" && !ycPagesAllowed())) return;
    const startedAt = Date.now();
    try {
      const count = await work();
      if (count !== null) read++;
      onSource?.({ source, startedAt, ms: Date.now() - startedAt, count: count ?? 0 });
    } catch (err) {
      if (!onSource) throw err;
      const error = sourceCode(err);
      log(`${SOURCE_NAMES[source]}: failed (${error}); the others go on`);
      onSource({ source, startedAt, ms: Date.now() - startedAt, count: null, error });
    }
  };
  await step("hn", async () => {
    const r = await collectHackerNews(log, { threads: s.hn_threads });
    parts.push(`HN: ${r.kept} job posts`);
    log(`Hacker News done: ${r.kept} of ${r.posts} posts stored`);
    const ads = await collectJobAds(log).catch((err: unknown) => log(`YC startups' job ads on Hacker News: failed (${sourceCode(err)})`));
    if (ads?.added) parts.push(`YC startups' ads: ${ads.added} new`);
    if (!ycPagesAllowed()) closeUnchecked();
    return r.kept + (ads?.added ?? 0);
  });
  await step("yc", async () => {
    const r = await collectYc(log, { maxAgeDays: s.yc_max_age_days, maxCompanies: s.yc_max_companies });
    parts.push(`YC: ${r.companies} companies`);
    log(`YC done: ${r.postings} recent postings at ${r.companies} companies`);
    return r.postings;
  });
  await step("boards", async () => {
    const r = await collectBoards(log, { maxAgeDays: s.board_max_age_days, only: boards, deep, lastRead, onRead: onSource });
    parts.push(`Remote boards: ${r.jobs} jobs at ${r.companies} companies`);
    log(`Remote boards done: ${r.jobs} jobs at ${r.companies} companies (${r.withSite} with the company's website)`);
    return r.read ? r.jobs : null;
  });
  await step("apis", async () => {
    // Free job APIs with India coverage; each runs only when you've added its free key in Settings.
    const r = await collectApis(log, { maxAgeDays: Math.min(s.board_max_age_days, 14), only: boards, onRead: onSource });
    if (r.keys) parts.push(`Job APIs: ${r.jobs} roles`);
    return r.read || !r.keys ? r.jobs : null;
  });
  await step("ats", async () => {
    const sites = await scanCompanySites(log);
    log(`Company websites: ${sites.scanned} scanned, ${sites.boards} job boards found, ${sites.inboxes} hiring inboxes added`);
    const r = await collectCompanyBoards(log, { maxAgeDays: s.board_max_age_days });
    parts.push(`Company job boards: ${r.jobs} roles at ${r.withJobs} companies`);
    log(`Company job boards done: ${r.boards} boards read, ${r.withJobs} with relevant openings (${r.jobs} roles)`);
    return r.jobs;
  });
  await step("directory", async () => {
    // the companies with roles for somebody here, a few hours apart; the daily run reads them all
    if (!sources.includes("ats")) {
      const b = await collectCompanyBoards(log, { maxAgeDays: s.board_max_age_days, between: true });
      if (b.boards) log(`Company job boards since this morning: ${b.boards} read, ${b.withJobs} with relevant openings (${b.jobs} roles)`);
    }
    // a slice of the ~56,000-board directory and the VC portfolio job boards each run (Mac only)
    // GitHub's runs read a bigger slice (FOUNDERLINE_DIRECTORY_BOARDS); the default suits a laptop
    const d = await collectDirectory(log, { maxAgeDays: s.board_max_age_days, maxBoards: Number(process.env.FOUNDERLINE_DIRECTORY_BOARDS) || undefined });
    if (d.read) parts.push(`Board directory: ${d.kept} roles from ${d.withJobs} of ${d.read} boards (${d.checked.toLocaleString()} of ${d.known.toLocaleString()} read so far)`);
    return d.kept;
  });
  await step("openlist", async () => {
    // large companies' hiring systems, from a list made anew each day: nothing to do until it has changed
    const o = await collectOpenList(log, { maxAgeDays: s.board_max_age_days });
    if (o.files) parts.push(`Open job list: ${o.kept} new roles${o.waiting || o.more ? " (more with the next run)" : ""}`);
    return o.kept;
  });
  await step("funding", async () => {
    // startups that just raised money: their site is checked for a careers page and published addresses,
    // then for founder emails, even before they post a role
    const f = await collectFunding(log);
    if (f.companyIds.length) {
      const sites = await scanCompanySites(log, { companyIds: f.companyIds });
      const emails = await enrichCompanies(log, f.companyIds, 60);
      log(`Funded startups: ${sites.boards} job boards and ${sites.inboxes + emails} addresses found`);
    }
    parts.push(`Funding news: ${f.withSite} startups that just raised`);
    return f.withSite;
  });
  if (onSource && sources.length && !read) throw new Error("No source could be read this time.");
  const merged = mergeDuplicateCompanies();
  if (merged) log(`Merged ${merged} startups that appeared twice (two monthly threads, or HN and YC)`);
  if (!catalog) {
    // with accounts these run per person, on their own copy (scripts/refresh-all.ts)
    rescoreAll();
    log("Scored every posting against your profile");
    const found = await enrichCompanies(log);
    rescoreAll();
    parts.push(`${found} founder emails found or guessed`);
  }
  const fresh = db()
    .prepare("SELECT COUNT(DISTINCT company_id) AS n FROM jobs WHERE closed_at IS NULL AND julianday(created_at) > julianday('now', '-1 day')")
    .get() as { n: number };
  parts.push(`${fresh.n} companies with openings new in the last 24 h`);
  return parts.join(" · ");
}
