import assert from "node:assert/strict";
import { test } from "node:test";
import type { Tenant } from "../lib/tenant";
import { DAY, iso, throwawayAccounts } from "./helpers";

/**
 * Turso's plan counts every row a statement looks at. On 1 January 2027 a third of a month's reads went in an hour: the
 * lists of companies went through all 23,000 open jobs again for each company they showed, since an index added for
 * something else looked better to the engine Turso runs (SQLite 3.45, the same as the libsql package these tests use).
 * So the engine itself is asked here how it means to go about each statement.
 */
const dir = throwawayAccounts();
const me: Tenant = { userId: 4, email: "a@example.test", name: "A", role: "admin", dbUrl: `file:${dir}/a.db`, secretMaterial: "a" };
interface Step { id: number; parent: number; detail: string }
const TABLES = "jobs|j|j2|o|tj|b|companies|c|people|p|p2|pp|drafts|d|u|job_marks|m|m2";

test("no statement goes through every job, company, person or email again for each row of something else", async () => {
  const [{ runAs }, { db }, store, { rescoreAll }, q, { dashboardData }, drafts, { sendingCapacity }, { domainCandidates }, { enrichmentCandidates }, { applyToday }, jobs, { learnJobs }] = await Promise.all([
    import("../lib/tenant"), import("../lib/db"), import("../lib/ingest/store"), import("../lib/score"), import("../lib/queries"), import("../lib/dashboard"), import("../lib/drafts"), import("../lib/capacity"), import("../lib/domains"), import("../lib/contacts"), import("../lib/apply-list"), import("../lib/jobs"), import("../lib/relevance/results"),
  ]);
  const [mailer, alerts, watch, { runAutopilot }] = await Promise.all([import("../lib/mailer"), import("../lib/alerts"), import("../lib/companies/watch"), import("../lib/autopilot")]);
  const wrong: string[] = [];
  const asked = new Set<string>();
  await runAs(me, async () => {
    const c = db();
    for (let i = 0; i < 12; i++) {
      const company_id = store.upsertCompany({ name: `Co ${i}`, domain: `co${i}.example.test`, website: `https://co${i}.example.test` });
      store.upsertPerson(company_id, { full_name: `Pat ${i}`, email: `pat@co${i}.example.test`, email_status: "public", is_founder: true });
      store.upsertJob({ source: i % 2 ? "ashby" : "hn", source_id: `j${i}`, company_id, title: "Full Stack Engineer", location: "Remote", remote: "Remote", text: "Anywhere in the world. You write React and Node.js code, build APIs and review code. 2+ years of experience.", url: `https://x.example.test/${i}`, posted_at: iso(Date.now() - DAY) });
    }
    const plain = c.prepare.bind(c);
    const seen = new Map<string, number>();
    c.prepare = ((sql: string) => {
      const s = plain(sql);
      seen.set(sql, Math.max(seen.get(sql) ?? 0, (sql.replace(/'(?:[^']|'')*'/g, "").match(/\?/g) ?? []).length));
      return s;
    }) as typeof c.prepare;
    try {
      rescoreAll();
      for (const f of ["best", "all", "reachable", "funded", "hn", "yc", "boards", "remote", "careers", "drafted", "nodraft"] as never[]) {
        try {
          q.matches(f, 40);
          q.matches(f, 40, "co");
          q.countMatches(f);
        } catch {
          // not one of its filters
        }
      }
      q.stats();
      dashboardData();
      drafts.nextCompanies(5);
      drafts.nextCompanies(5, { sendableOnly: true });
      drafts.dueFollowups();
      sendingCapacity({ fresh: true });
      domainCandidates(10);
      enrichmentCandidates(10);
      applyToday();
      learnJobs();
      // …and what the hourly autopilot asks, with an email that waits about a company and no role
      c.prepare("INSERT INTO drafts (company_id, kind, status, subject, body, to_email, approved_by, created_at, updated_at) VALUES (1, 'first', 'approved', 'Hello', 'Hi', 'pat@co0.example.test', 'auto', ?, ?)").run(iso(Date.now()), iso(Date.now()));
      await mailer.recallPlanned();
      await mailer.scheduleApproved(() => {}).catch(() => "");
      q.settleScheduled();
      mailer.dailyAllowance();
      mailer.loadSlots();
      alerts.recentAlerts();
      await alerts.runJobAlerts().catch(() => null);
      watch.companyNews();
      await runAutopilot(() => {}).catch(() => "");
      const list = { tab: "all", q: "", where: "", mode: "", exp: null, days: null, added: null, min: 0, source: "", sort: "new", page: 1 };
      for (const more of [{}, { sort: "match" }, { sort: "added" }, { tab: "saved" }, { tab: "applied" }, { only: "out" }, { only: "check", sort: "match" }, { days: 1 }, { q: "co" }, { where: "home", home: ["IN"] }]) jobs.listJobs({ ...list, ...more } as never);
      jobs.jobTabCounts();
      jobs.leftOutCount();
      jobs.olderCount();
      jobs.sortedJobs();
      jobs.sourceBreakdown();
    } finally {
      c.prepare = plain as typeof c.prepare;
    }
    for (const [sql, n] of seen) {
      if (!/^\s*(?:select|with|update)/i.test(sql)) continue;
      let plan: Step[];
      try {
        plan = c.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...Array<string>(n).fill("[]")) as Step[];
      } catch {
        plan = c.prepare(`EXPLAIN QUERY PLAN ${sql}`).all({ min: 1, cut: "", now: "", since: "" }) as Step[];
      }
      const short = sql.replace(/\s+/g, " ").trim().slice(0, 110);
      asked.add(short);
      const inLoop = (s: Step): boolean => {
        // in a subquery that's answered for each row, or after another table of the same join
        for (let at: Step | undefined = s; at; at = plan.find((x) => x.id === at!.parent)) {
          if (/^LIST SUBQUERY/.test(at.detail)) return false; // made once, then looked up
          if (/^CORRELATED/.test(at.detail)) return true;
        }
        const before = plan.filter((x) => x.parent === s.parent && x.id < s.id && /^(?:SCAN|SEARCH)\b/.test(x.detail));
        return before.length > 0;
      };
      for (const s of plan) {
        const m = new RegExp(`^(SCAN|SEARCH) (${TABLES})\\b(.*)$`).exec(s.detail);
        if (!m || !inLoop(s) || plan.some((x) => x.detail === `CO-ROUTINE ${m[2]}` || x.detail === `MATERIALIZE ${m[2]}`)) continue;
        // found by what the row before gives: its id, its company, its address. Not by "still open", which thousands are
        if (m[1] === "SCAN" || !/\((?:rowid|company_id|job_id|parent_id|person_id|id|<expr>)=\?/.test(m[3])) wrong.push(`${short}\n      ${s.detail}`);
      }
    }
  });
  assert.ok(asked.size > 40, `${asked.size} statements looked at`);
  assert.deepEqual(wrong, []);
});
