import { addColumns, columnsNow, db } from "../db";
import { mailboxKey } from "../mailbox-key";
import { noteMailboxSend } from "../mailbox-ledger";
import { putSetting, setting } from "../settings";
import { currentTenant, tenantBag } from "../tenant";
import { Told } from "../told";

/**
 * Columns that came after a table was first made. A new workspace's tables get them at once (more(),
 * in SCHEMA); an older one's are altered. Nothing is ever renamed or dropped. No name may be an SQL
 * word: Turso hands such a column back in capitals (tests/sql-names.test.ts).
 */
const ADDED: Record<string, Record<string, string>> = {
  proposals: {
    // 22 Dec (the mailbox): which address a proposal went from, and its Message-ID
    sent_via: "TEXT",
    message_id: "TEXT",
    // 23 Dec (automation): written by itself, and why it waits for you; who gave the address (the
    // post, or you); what to look at before it goes; whether your file goes along
    auto: "INTEGER",
    held: "TEXT",
    to_by: "TEXT",
    checks: "TEXT",
    with_file: "INTEGER",
  },
  opportunities: {
    // the shared pool (lib/freelance/pool.ts): what the listing said when it was last written down, so
    // only a listing that really changed is written again; its Apply page, to know one opening on two
    // sources; and when its source took it down
    content_hash: "TEXT",
    link_key: "TEXT",
    closed_at: "TEXT",
    // contractor and freelance work told apart (lib/freelance/kinds.ts): what you said this is, and
    // when. What the rules made of it stays beside it, untouched.
    kind_set: "TEXT",
    kind_set_at: "TEXT",
    // 23 Dec (matching): what the post says about the deal (lib/freelance/facts.ts, as JSON), whether
    // you may take it and why not, what it asks for that you haven't named, and how much there was to go on
    facts: "TEXT",
    can: "TEXT",
    can_why: "TEXT",
    missing: "TEXT",
    sure: "TEXT",
    // 24 Dec (one decision for every workspace, lib/relevance): what the score is made of, and every
    // country a source lists it as open to
    fit_parts: "TEXT",
    why_code: "TEXT",
    places: "TEXT",
    // what this workspace's AI found where the rules couldn't tell (lib/relevance/ai-reading.ts)
    ai_reading: "TEXT",
    // how it's open to you and which country it belongs to, in a word each, for counts
    access: "TEXT",
    from_country: "TEXT",
  },
  clients: { work: "TEXT", work_at: "TEXT" },
  // you said there's nothing to answer
  work_replies: { done_at: "TEXT" },
  proposal_sends: {
    // 23 Dec (answers): Gmail's number for its conversation ('' once looked for in vain), and since
    // when answers to it are looked for
    thread_ref: "TEXT",
    watched_at: "TEXT",
  },
};

const more = (table: string) => Object.entries(ADDED[table]).map(([name, type]) => `${name} ${type},`).join(" ");

/**
 * The tables of client work, made in a contractor or freelance workspace's own database the first
 * time it needs them. A Regular Jobs database never gets them: asked for one there, this refuses.
 * All additive.
 */
const SCHEMA = `
CREATE TABLE IF NOT EXISTS opportunities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL,
  external_id TEXT NOT NULL,
  url TEXT NOT NULL,
  apply_url TEXT,
  title TEXT NOT NULL,
  client TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  posted_at TEXT,
  expires_at TEXT,
  employment TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '[]',
  location TEXT NOT NULL DEFAULT '',
  budget TEXT,
  class TEXT NOT NULL,
  confidence REAL NOT NULL,
  reason TEXT NOT NULL,
  flags TEXT NOT NULL DEFAULT '[]',
  score INTEGER,
  score_why TEXT NOT NULL DEFAULT '[]',
  fingerprint TEXT NOT NULL,
  also_on TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'saved', 'dismissed', 'applied')),
  first_seen_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  ${more("opportunities")}
  UNIQUE (source, external_id)
);
CREATE INDEX IF NOT EXISTS opportunities_list ON opportunities (status, posted_at);
CREATE INDEX IF NOT EXISTS opportunities_fingerprint ON opportunities (fingerprint);

-- the client CRM: one card per client or project, moving through the stages
CREATE TABLE IF NOT EXISTS clients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  contact_name TEXT NOT NULL DEFAULT '',
  contact_email TEXT NOT NULL DEFAULT '',
  stage TEXT NOT NULL DEFAULT 'new' CHECK (stage IN ('new', 'qualified', 'proposal_drafted', 'awaiting_approval', 'submitted', 'replied', 'meeting', 'negotiation', 'won', 'lost', 'archived')),
  opportunity_id INTEGER,
  project TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL DEFAULT '',
  requirements TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '[]',
  proposed_value REAL,
  confirmed_value REAL,
  currency TEXT NOT NULL DEFAULT 'USD',
  next_step TEXT NOT NULL DEFAULT '',
  remind_on TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  ${more("clients")}
  stage_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS clients_stage ON clients (stage, updated_at);
CREATE UNIQUE INDEX IF NOT EXISTS clients_opportunity ON clients (opportunity_id) WHERE opportunity_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS client_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('note', 'stage', 'proposal', 'value')),
  body TEXT NOT NULL,
  at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS client_events_client ON client_events (client_id, at);

-- proposals: written from the business profile, edited and sent by you
CREATE TABLE IF NOT EXISTS proposals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER,
  opportunity_id INTEGER,
  channel TEXT NOT NULL CHECK (channel IN ('email', 'link')),
  to_email TEXT,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  questions TEXT NOT NULL DEFAULT '[]',
  unchecked TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'archived')),
  model TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  ${more("proposals")}
  sent_at TEXT
);
CREATE INDEX IF NOT EXISTS proposals_status ON proposals (status, updated_at);
CREATE INDEX IF NOT EXISTS proposals_client ON proposals (client_id);

-- what was approved to go, exactly as it was approved, and what became of it (lib/freelance/outbox.ts).
-- The address, sender, text and file never change afterwards; only the state and its times do.
CREATE TABLE IF NOT EXISTS proposal_sends (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  proposal_id INTEGER NOT NULL,
  opportunity_id INTEGER,
  client_id INTEGER,
  channel TEXT NOT NULL,
  state TEXT NOT NULL,
  auto INTEGER NOT NULL DEFAULT 0,
  mailbox TEXT,
  mailbox_user INTEGER,
  from_email TEXT,
  from_name TEXT,
  reply_to TEXT,
  to_email TEXT,
  to_key TEXT,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  file_ref TEXT,
  file_name TEXT,
  file_hash TEXT,
  due_at TEXT,
  due_why TEXT,
  claim TEXT,
  claimed_at TEXT,
  message_id TEXT,
  said TEXT,
  error TEXT,
  approved_at TEXT,
  sent_at TEXT,
  confirmed_at TEXT,
  looked_at TEXT,
  replied_at TEXT,
  created_at TEXT NOT NULL,
  ${more("proposal_sends")}
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS proposal_sends_queue ON proposal_sends (state, due_at);
CREATE INDEX IF NOT EXISTS proposal_sends_proposal ON proposal_sends (proposal_id);
-- a proposal is on its way once, and a person is written to once
CREATE UNIQUE INDEX IF NOT EXISTS proposal_sends_live ON proposal_sends (proposal_id)
  WHERE state IN ('scheduled', 'sending', 'unknown', 'accepted', 'confirmed', 'manual', 'submitted');
CREATE UNIQUE INDEX IF NOT EXISTS proposal_sends_person ON proposal_sends (to_key)
  WHERE to_key IS NOT NULL AND state IN ('scheduled', 'sending', 'unknown', 'accepted', 'confirmed', 'manual', 'submitted', 'bounced');

-- answers to what was sent (lib/freelance/replies.ts): a short preview of each, never a mailbox. One that
-- isn't an answer after all, or that you removed, keeps only its key, so it isn't taken in again.
CREATE TABLE IF NOT EXISTS work_replies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  message_key TEXT NOT NULL UNIQUE,
  message_id TEXT,
  send_id INTEGER,
  found_in TEXT,
  matched_by TEXT NOT NULL,
  maybe TEXT NOT NULL DEFAULT '[]',
  from_email TEXT NOT NULL DEFAULT '',
  from_name TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL DEFAULT '',
  snippet TEXT,
  kind TEXT NOT NULL,
  kind_by TEXT NOT NULL DEFAULT 'rules',
  at TEXT NOT NULL,
  seen_at TEXT,
  answered_at TEXT,
  ${more("work_replies")}
  moved_from TEXT,
  trimmed_at TEXT,
  dropped_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS work_replies_at ON work_replies (at);
CREATE INDEX IF NOT EXISTS work_replies_send ON work_replies (send_id);

-- what the automation did each day (UTC), for its page
CREATE TABLE IF NOT EXISTS work_days (
  day TEXT PRIMARY KEY,
  runs INTEGER NOT NULL DEFAULT 0,
  fits INTEGER NOT NULL DEFAULT 0,
  drafted INTEGER NOT NULL DEFAULT 0,
  held INTEGER NOT NULL DEFAULT 0,
  planned INTEGER NOT NULL DEFAULT 0,
  sent INTEGER NOT NULL DEFAULT 0,
  trial INTEGER NOT NULL DEFAULT 0,
  failed INTEGER NOT NULL DEFAULT 0,
  unsure INTEGER NOT NULL DEFAULT 0
);
`;

/** After the columns exist. Chosen from the query plans of the pass (docs/freelance-pipeline.md). */
/** What each source brought, day by day (UTC): counted as it arrives, because listings nobody used are deleted later. */
const ARRIVALS = `CREATE TABLE IF NOT EXISTS arrivals (
  day TEXT NOT NULL,
  source TEXT NOT NULL,
  n INTEGER NOT NULL,
  PRIMARY KEY (day, source)
)`;

/**
 * …and what they were found to be as they arrived (your kind of work, open to you, a high fit), for the
 * Numbers page. The country is the one a listing belongs to, "" when it names none.
 */
const ARRIVED_AS = `CREATE TABLE IF NOT EXISTS arrived_as (
  day TEXT NOT NULL,
  source TEXT NOT NULL,
  can TEXT NOT NULL,
  code TEXT NOT NULL,
  access TEXT NOT NULL,
  from_country TEXT NOT NULL,
  high INTEGER NOT NULL,
  n INTEGER NOT NULL,
  PRIMARY KEY (day, source, can, code, access, from_country, high)
)`;

const INDEXES = `
CREATE INDEX IF NOT EXISTS opportunities_link ON opportunities (link_key) WHERE link_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS opportunities_expires ON opportunities (expires_at) WHERE expires_at IS NOT NULL;
`;

/**
 * What was sent before proposal_sends existed gets its row there. Adds only: one that has a row is
 * left alone, so it can stop half-way and run again.
 */
function fillSends(c: ReturnType<typeof db>): void {
  c.exec(`INSERT INTO proposal_sends (proposal_id, opportunity_id, client_id, channel, state, mailbox, from_email, to_email, subject, body, message_id, approved_at, sent_at, created_at, updated_at)
    SELECT p.id, p.opportunity_id, p.client_id, p.channel, CASE WHEN p.sent_via IS NULL THEN 'manual' ELSE 'accepted' END,
           CASE WHEN p.sent_via LIKE 'personal:%' THEN 'personal' WHEN p.sent_via LIKE 'business:%' THEN 'business' END,
           CASE WHEN instr(p.sent_via, ':') > 0 THEN substr(p.sent_via, instr(p.sent_via, ':') + 1) END,
           p.to_email, p.subject, p.body, p.message_id, p.sent_at, p.sent_at, COALESCE(p.sent_at, p.updated_at), p.updated_at
      FROM proposals p WHERE p.status = 'sent' AND NOT EXISTS (SELECT 1 FROM proposal_sends s WHERE s.proposal_id = p.id)`);
  const open = c.prepare("SELECT id, from_email, to_email, sent_at, message_id FROM proposal_sends WHERE to_key IS NULL AND to_email IS NOT NULL AND channel = 'email' AND state <> 'dryrun' ORDER BY id").all() as {
    id: number;
    from_email: string | null;
    to_email: string;
    sent_at: string | null;
    message_id: string | null;
  }[];
  const space = currentTenant()?.workspace?.id ?? 0;
  for (const r of open) {
    // the first email to a person carries their key; a second one from before this rule keeps none
    c.prepare("UPDATE OR IGNORE proposal_sends SET to_key = ? WHERE id = ?").run(mailboxKey(r.to_email), r.id);
    if (r.from_email && r.sent_at) noteMailboxSend(`w${space}:${r.id}`, { from: r.from_email, to: r.to_email, at: r.sent_at, state: "sent", messageId: r.message_id });
  }
}

/** Bump when SCHEMA, ADDED or INDEXES change: a workspace that has this version skips the checks. */
const FREELANCE_SCHEMA_VERSION = "10";

type Bag = { __flFreelanceReady?: boolean };

/** Work for a contractor or freelance workspace was about to run on a job search's data. */
export class NotClientWorkError extends Told {
  constructor() {
    super("That belongs to a contractor or freelance workspace, not to Regular Jobs.");
  }
}

function clientWorkOnly(): void {
  const t = currentTenant();
  if (t && t.workspace?.kind !== "freelance") throw new NotClientWorkError();
}

/** Saves a setting of client work (its profile, mailbox, searches…): never among a job search's. */
export function putWorkSetting(key: string, value: string): void {
  clientWorkOnly();
  putSetting(key, value);
}

/** This workspace's database, with its tables. */
export function freelanceDb() {
  clientWorkOnly();
  const c = db();
  const bag = tenantBag<Bag>();
  if (!bag.__flFreelanceReady) {
    if (setting("freelance_schema") !== FREELANCE_SCHEMA_VERSION) {
      c.exec(SCHEMA);
      const have = columnsNow(c);
      for (const [table, columns] of Object.entries(ADDED)) addColumns(c, table, columns, have(table));
      c.exec(INDEXES);
      c.exec(ARRIVALS);
      c.exec(ARRIVED_AS);
      // from before anything was counted: the listings that are still here
      c.exec("INSERT OR IGNORE INTO arrivals (day, source, n) SELECT substr(first_seen_at, 1, 10), source, COUNT(*) FROM opportunities GROUP BY 1, 2");
      if (!setting("arrivals_since")) putSetting("arrivals_since", new Date().toISOString());
      fillSends(c);
      putSetting("freelance_schema", FREELANCE_SCHEMA_VERSION);
    }
    bag.__flFreelanceReady = true;
  }
  return c;
}
