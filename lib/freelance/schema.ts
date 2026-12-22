import { db } from "../db";
import { putSetting, setting } from "../settings";
import { tenantBag } from "../tenant";

/**
 * The Freelance & Contractor tables, made in a freelance workspace's own database the first time
 * it needs them (so Regular Jobs databases never get them). All additive.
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
  sent_at TEXT
);
CREATE INDEX IF NOT EXISTS proposals_status ON proposals (status, updated_at);
CREATE INDEX IF NOT EXISTS proposals_client ON proposals (client_id);
`;

/** Columns added after a table was first made: [table, column, type]. Nothing is ever renamed or dropped. */
const ADDED: [string, string, string][] = [
  // 22 Dec (the mailbox): which address a proposal went from, and its Message-ID
  ["proposals", "sent_via", "TEXT"],
  ["proposals", "message_id", "TEXT"],
  // the shared pool (lib/freelance/pool.ts): what the listing said when it was last written down, so
  // only a listing that really changed is written again; its Apply page, to know one opening on two
  // sources; and when its source took it down
  ["opportunities", "content_hash", "TEXT"],
  ["opportunities", "link_key", "TEXT"],
  ["opportunities", "closed_at", "TEXT"],
];

/** After the columns exist. Chosen from the query plans of the pass (docs/freelance-pipeline.md). */
const INDEXES = `
CREATE INDEX IF NOT EXISTS opportunities_link ON opportunities (link_key) WHERE link_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS opportunities_expires ON opportunities (expires_at) WHERE expires_at IS NOT NULL;
`;

/** Bump when SCHEMA, ADDED or INDEXES change: a workspace that has this version skips the checks. */
const FREELANCE_SCHEMA_VERSION = "2";

type Bag = { __flFreelanceReady?: boolean };

/** This freelance workspace's database, with its tables. */
export function freelanceDb() {
  const c = db();
  const bag = tenantBag<Bag>();
  if (!bag.__flFreelanceReady) {
    if (setting("freelance_schema") !== FREELANCE_SCHEMA_VERSION) {
      c.exec(SCHEMA);
      const have = new Map<string, Set<string>>();
      for (const [table, column, type] of ADDED) {
        if (!have.has(table)) have.set(table, new Set((c.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((x) => x.name)));
        if (!have.get(table)!.has(column)) c.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
      }
      c.exec(INDEXES);
      putSetting("freelance_schema", FREELANCE_SCHEMA_VERSION);
    }
    bag.__flFreelanceReady = true;
  }
  return c;
}
