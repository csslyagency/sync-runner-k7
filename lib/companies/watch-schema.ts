/**
 * The companies and lists somebody watches, and the news about them: in each account's and each
 * workspace's own database, since they're that person's. Used by lib/db.ts; all additive.
 */
export const WATCH_SCHEMA = [
  // hand-picked companies, by their key in the company directory (lib/companies/book.ts)
  `CREATE TABLE IF NOT EXISTS watched_companies (
    "key" TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    board TEXT,
    from_change INTEGER NOT NULL DEFAULT 0,
    added_at TEXT NOT NULL
  )`,
  // …and lists that fill themselves: a filter of the directory, with the companies it has told about already
  `CREATE TABLE IF NOT EXISTS watch_lists (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    rule TEXT NOT NULL,
    known TEXT NOT NULL DEFAULT '[]',
    added_at TEXT NOT NULL
  )`,
  // what there is to tell, each once: a change at a company, a company that joined a list, a new role
  `CREATE TABLE IF NOT EXISTS company_news (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    about TEXT NOT NULL UNIQUE,
    "key" TEXT NOT NULL,
    name TEXT NOT NULL,
    say TEXT NOT NULL,
    quote TEXT,
    url TEXT,
    ref_id INTEGER,
    at TEXT NOT NULL,
    seen_at TEXT,
    sent_at TEXT
  )`,
  "CREATE INDEX IF NOT EXISTS idx_company_news_at ON company_news(at)",
];
