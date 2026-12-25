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
/** What an engineer's post says, for a made-up one whose title is about something else (its date, its place). */
export const DEV_WORK = " You write TypeScript code for REST APIs in Node.js with React and Postgres, with code reviews.";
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

/** A made-up person with an (empty) account database of their own. */
export async function madeUpPerson(email: string, name = "Test Person") {
  const { homeDb, findUserByEmail } = await import("../lib/accounts");
  const dir = process.env.FOUNDERLINE_LOCAL_ACCOUNT_DIR!;
  const db = `fl-u-${email.replace(/[^a-z0-9]/gi, "")}`;
  homeDb()
    .prepare("INSERT INTO users (email, name, role, password_hash, db_name, db_url, created_at) VALUES (?, ?, 'member', 'none$google', ?, ?, ?)")
    .run(email, name, db, `file:${dir}/${db}.db`, iso(Date.now()));
  return findUserByEmail(email)!;
}

/** What Next would say about the request a page or a button is running for (standInForNext). */
export const request = { path: "/" as string | null, cookies: new Map<string, string>(), dest: "" };
/** What a redirect() in the code under test throws. */
export class WentTo extends Error {
  constructor(readonly to: string) {
    super(`redirect to ${to}`);
  }
}

/** next/headers, next/navigation, next/cache and next/server without a running Next: call it before importing what uses them. */
export function standInForNext(): void {
  const jar = {
    get: (name: string) => (request.cookies.has(name) ? { name, value: request.cookies.get(name)! } : undefined),
    set: (name: string, value: string) => void request.cookies.set(name, value),
    delete: (name: string) => void request.cookies.delete(name),
  };
  const headers = { get: (name: string) => (name === "x-cd-path" ? request.path : name === "sec-fetch-dest" ? request.dest || null : null) };
  const go = (to: string): never => {
    throw new WentTo(to);
  };
  const stand: Record<string, object> = {
    "next/headers": { cookies: async () => jar, headers: async () => headers },
    "next/navigation": {
      redirect: go,
      notFound: () => go("/404"),
      unstable_rethrow: (e: unknown) => {
        if (e instanceof WentTo) throw e;
      },
    },
    "next/cache": { revalidatePath: () => undefined },
    "next/server": { NextResponse: (require("next/server") as { NextResponse: unknown }).NextResponse, after: () => undefined },
  };
  for (const [name, exports] of Object.entries(stand)) {
    const file = require.resolve(name);
    require.cache[file] = Object.assign(new (require("node:module").Module)(file), { filename: file, loaded: true, exports });
  }
}

/** Where the code under test sent the browser. */
export async function whereTo(fn: () => unknown): Promise<string> {
  try {
    await fn();
  } catch (e) {
    if (e instanceof WentTo) return e.to;
    throw e;
  }
  return "nowhere";
}
