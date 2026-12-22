import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after } from "node:test";
import type { Found } from "../lib/freelance/fetch";

/**
 * A throwaway set of accounts in the system's temp folder: made-up people, file databases, gone
 * when the test file ends. Call it before importing anything that opens a database.
 */
export function throwawayAccounts(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "colddoor-test-"));
  Object.assign(process.env, {
    FOUNDERLINE_MULTI_USER: "1",
    FOUNDERLINE_HOME_DB_URL: `file:${dir}/home.db`,
    FOUNDERLINE_GROUP_TOKEN: "test",
    FOUNDERLINE_SESSION_SECRET: "0".repeat(64),
    FOUNDERLINE_LOCAL_ACCOUNT_DIR: dir,
    FOUNDERLINE_CATALOG_DB_URL: `file:${dir}/catalog.db`,
    FOUNDERLINE_CATALOG_WORK: `${dir}/no-catalogue-copy.db`,
  });
  after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
export const iso = (t: number): string => new Date(t).toISOString();

/** A made-up listing. */
export const listing = (o: Partial<Found> = {}): Found => ({
  source: "jobicy",
  externalId: "1",
  url: `https://example.test/${o.source ?? "jobicy"}/${o.externalId ?? 1}`,
  applyUrl: null,
  title: "React contractor",
  client: "Acme",
  text: "Build things.",
  postedAt: iso(Date.now() - HOUR),
  expiresAt: null,
  employment: "Contract",
  tags: [],
  location: "",
  budget: null,
  ...o,
});
