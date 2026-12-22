import { addColumns, db } from "../db";
import { putSetting, setting } from "../settings";
import { currentTenant, tenantBag } from "../tenant";

/**
 * Columns that came after a table was first made. A new workspace's tables get them at once (more(),
 * in SCHEMA); an older one's are altered. Nothing is ever renamed or dropped.
 */
const ADDED: Record<string, Record<string, string>> = {
  proposals: {
    // 22 Dec (the mailbox): which address a proposal went from, and its Message-ID
    sent_via: "TEXT",
    message_id: "TEXT",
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
  },
  clients: { work: "TEXT", work_at: "TEXT" },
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
`;

/** After the columns exist. Chosen from the query plans of the pass (docs/freelance-pipeline.md). */
const INDEXES = `
CREATE INDEX IF NOT EXISTS opportunities_link ON opportunities (link_key) WHERE link_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS opportunities_expires ON opportunities (expires_at) WHERE expires_at IS NOT NULL;
`;

/** Bump when SCHEMA, ADDED or INDEXES change: a workspace that has this version skips the checks. */
const FREELANCE_SCHEMA_VERSION = "4";

type Bag = { __flFreelanceReady?: boolean };

/** Work for a contractor or freelance workspace was about to run on a job search's data. */
export class NotClientWorkError extends Error {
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
      for (const [table, columns] of Object.entries(ADDED)) addColumns(c, table, columns);
      c.exec(INDEXES);
      putSetting("freelance_schema", FREELANCE_SCHEMA_VERSION);
    }
    bag.__flFreelanceReady = true;
  }
  return c;
}
