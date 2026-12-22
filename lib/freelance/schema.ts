import { db } from "../db";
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

type Bag = { __flFreelanceReady?: boolean };

/** This freelance workspace's database, with its tables. */
export function freelanceDb() {
  const c = db();
  const bag = tenantBag<Bag>();
  if (!bag.__flFreelanceReady) {
    c.exec(SCHEMA);
    // added 22 Dec (the mailbox): which address a proposal went from, and its Message-ID
    const cols = new Set((c.prepare("PRAGMA table_info(proposals)").all() as { name: string }[]).map((x) => x.name));
    if (!cols.has("sent_via")) c.exec("ALTER TABLE proposals ADD COLUMN sent_via TEXT");
    if (!cols.has("message_id")) c.exec("ALTER TABLE proposals ADD COLUMN message_id TEXT");
    bag.__flFreelanceReady = true;
  }
  return c;
}
