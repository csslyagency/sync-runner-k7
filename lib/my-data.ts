import { db } from "./db";
import { freelanceDb } from "./freelance/schema";
import { currentTenant } from "./tenant";

/**
 * Everything that's yours in one workspace, as plain JSON (Account, "Your data"): what you told ColdDoor
 * about yourself, what was written and sent for you, what came back, and what you did with which listing.
 *
 * Left out on purpose: your keys (whoever finds the file could use them; connect them again instead), the
 * PDFs themselves (they open and save from Profile), and the job listings you never did anything with.
 */

const SETTINGS = `SELECT "key", value FROM settings
  WHERE "key" NOT LIKE 'secret:%' AND "key" NOT LIKE '%cache%' AND "key" NOT LIKE 'extension_%'
    AND "key" NOT IN ('gas_url', 'gemini_models', 'claude_models') ORDER BY 1`;
const FILES = "SELECT name, mime, length(bytes) AS bytes, updated_at FROM files ORDER BY name";
const BOTH: Record<string, string> = {
  settings: SETTINGS,
  files: FILES,
  saved_answers: "SELECT * FROM saved_answers ORDER BY id",
  skills: "SELECT * FROM skill_facts ORDER BY skill",
  submitted_forms: "SELECT * FROM apply_attempts ORDER BY id",
  ai_use: "SELECT * FROM ai_usage ORDER BY id",
  ai_settings_changed: "SELECT * FROM ai_changes ORDER BY id",
  companies_picked_to_watch: `SELECT * FROM watched_companies ORDER BY "key"`,
  company_lists: "SELECT id, name, rule, added_at FROM watch_lists ORDER BY id",
  company_news: "SELECT * FROM company_news ORDER BY id",
};

/** The listings something of yours hangs on. */
const MY_JOBS = `SELECT job_id FROM job_marks UNION SELECT job_id FROM drafts WHERE job_id IS NOT NULL
  UNION SELECT job_id FROM apply_attempts UNION SELECT job_id FROM job_ai`;

const JOB_SEARCH: Record<string, string> = {
  profile: "SELECT * FROM profile",
  ...BOTH,
  emails: "SELECT d.*, c.name AS company FROM drafts d LEFT JOIN companies c ON c.id = d.company_id ORDER BY d.id",
  people: "SELECT * FROM people WHERE id IN (SELECT person_id FROM drafts WHERE person_id IS NOT NULL) ORDER BY id",
  startups: "SELECT * FROM companies WHERE id IN (SELECT company_id FROM drafts) OR status = 'skipped' ORDER BY id",
  jobs: `SELECT * FROM jobs WHERE id IN (${MY_JOBS}) ORDER BY id`,
  job_marks: "SELECT * FROM job_marks ORDER BY job_id",
  written_for_jobs: "SELECT * FROM job_ai ORDER BY job_id, kind",
  watched_companies: "SELECT * FROM watched_boards ORDER BY id",
  jobs_from_your_mail: "SELECT * FROM inbox_jobs ORDER BY id",
};

const CLIENT_WORK: Record<string, string> = {
  ...BOTH,
  clients: "SELECT * FROM clients ORDER BY id",
  client_history: "SELECT * FROM client_events ORDER BY id",
  proposals: "SELECT * FROM proposals ORDER BY id",
  sent: "SELECT * FROM proposal_sends ORDER BY id",
  answers: "SELECT * FROM work_replies ORDER BY id",
  opportunities: `SELECT * FROM opportunities WHERE status <> 'new' OR id IN (SELECT opportunity_id FROM proposals) OR id IN (SELECT opportunity_id FROM clients) ORDER BY id`,
};

/** In pieces, so a long history is sent as it's read out (a page's answer may not be larger than 4.5 MB in one go). */
export function myData(at = new Date()): ReadableStream<Uint8Array> {
  const w = currentTenant()?.workspace;
  const conn = w ? freelanceDb() : db();
  const about = { made_at: at.toISOString(), workspace: w?.name ?? "Regular Jobs", left_out: "keys, the PDFs themselves, and listings you did nothing with" };
  const encoder = new TextEncoder();
  const pieces = [`{\n"about": ${JSON.stringify(about)}`];
  // all of it is read here, while this workspace's database is the one in use
  for (const [name, sql] of Object.entries(w ? CLIENT_WORK : JOB_SEARCH)) {
    const rows = (conn.prepare(sql).all() as Record<string, unknown>[]).map(({ _metadata, ...row }) => row);
    pieces.push(`,\n${JSON.stringify(name)}: ${JSON.stringify(rows, null, 1)}`);
  }
  pieces.push("\n}\n");
  return new ReadableStream({
    pull(out) {
      const next = pieces.shift();
      if (next === undefined) out.close();
      else out.enqueue(encoder.encode(next));
    },
  });
}
