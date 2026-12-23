// Loaded before every test (npm test). Tests use throwaway files and made-up people only, so this
// refuses to start with anything that could reach real data, and blocks every connection that
// leaves this computer: a test can't email, read a job board or touch a real database by mistake.
// It also starts no programs (some of the app's own buttons do, with the real settings in them) and
// keeps out of data/, where a copy of the app used by one person has its files.
import childProcess from "node:child_process";
import dns from "node:dns";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import tls from "node:tls";

const real = ["TURSO_DATABASE_URL", "TURSO_AUTH_TOKEN", "FOUNDERLINE_HOME_DB_URL", "FOUNDERLINE_CATALOG_DB_URL", "FOUNDERLINE_GROUP_TOKEN", "GMAIL_APP_PASSWORD", "BREVO_API_KEY", "GEMINI_API_KEY", "VERCEL_OIDC_TOKEN"];
const set = real.filter((k) => process.env[k]?.trim());
if (set.length) {
  console.error(`Tests refuse to run with real settings in the environment: ${set.join(", ")}. Unset them first.`);
  process.exit(1);
}
delete process.env.ANTHROPIC_API_KEY; // some shells carry one for other tools; the app must never use it here
process.env.FOUNDERLINE_TEST = "1";

const local = (h) => h === undefined || h === "" || h === "localhost" || h === "::1" || h === "[::1]" || /^127\./.test(h);
const check = (args) => {
  const o = Array.isArray(args[0]) ? args[0][0] : args[0];
  const host = typeof o === "object" && o !== null ? (o.path ? undefined : (o.host ?? o.hostname)) : typeof args[1] === "string" ? args[1] : undefined;
  if (!local(host)) throw new Error(`Blocked by tests/guard.mjs: a test tried to reach ${host}`);
};
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  check(args);
  return connect.apply(this, args);
};
const tlsConnect = tls.connect;
tls.connect = (...args) => {
  check(args);
  return tlsConnect(...args);
};

/** What a test tried and didn't get: tests/doors.test.ts presses every button and reads this. */
const refused = (globalThis.__guardRefused = []);
const refuse = (what) => {
  refused.push(what);
  return new Error(`Blocked by tests/guard.mjs: a test tried to ${what}`);
};

// names aren't looked up on the internet either; a test that needs an answer brings its own (mock.method)
const nobody = (name) => Object.assign(refuse(`look up ${name}`), { code: "ENOTFOUND" });
for (const how of Object.keys(dns.promises).filter((k) => /^(lookup|resolve|reverse)/.test(k))) {
  const real = dns.promises[how];
  dns.promises[how] = async (name, ...rest) => {
    if (how === "lookup" && (local(name) || net.isIP(name))) return real.call(dns.promises, name, ...rest);
    throw nobody(name);
  };
}

if (process.env.NODE_TEST_CONTEXT) {
  // a test file, not the runner that starts them. Only esbuild may be started: it's what reads the TypeScript.
  for (const how of ["spawn", "spawnSync", "exec", "execSync", "execFile", "execFileSync", "fork"]) {
    const real = childProcess[how];
    childProcess[how] = (what, ...rest) => {
      if (/[\\/]node_modules[\\/](@esbuild|esbuild)[\\/]/.test(String(what))) return real(what, ...rest);
      throw refuse(`start ${[what, ...(Array.isArray(rest[0]) ? rest[0] : [])].join(" ").slice(0, 120)}`);
    };
  }
}

const kept = path.join(process.cwd(), "data") + path.sep;
const inside = (p) => (typeof p === "string" || p instanceof URL) && `${path.resolve(p instanceof URL ? p.pathname : p)}${path.sep}`.startsWith(kept);
for (const how of ["readFileSync", "writeFileSync", "appendFileSync", "openSync", "mkdirSync", "readdirSync", "rmSync", "unlinkSync", "renameSync", "copyFileSync", "createReadStream", "createWriteStream"]) {
  const real = fs[how];
  fs[how] = function (...args) {
    if (args.slice(0, 2).some(inside)) throw refuse(`use ${args[0]}`);
    return real.apply(this, args);
  };
}
const there = fs.existsSync;
fs.existsSync = (p) => !inside(p) && there(p);
// the database driver opens its files itself: without accounts of its own, a test finds an empty one in the temp folder
const spare = path.join(os.tmpdir(), `colddoor-test-spare-${process.pid}`);
for (const [name, file] of [["FOUNDERLINE_DB", "one.db"], ["FOUNDERLINE_REPLICA", "copy.db"], ["FOUNDERLINE_CATALOG_WORK", "work.db"]]) process.env[name] ||= path.join(spare, file);
process.on("exit", () => fs.rmSync(spare, { recursive: true, force: true }));
syncBuiltinESMExports();
