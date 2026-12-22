// Loaded before every test (npm test). Tests use throwaway files and made-up people only, so this
// refuses to start with anything that could reach real data, and blocks every connection that
// leaves this computer: a test can't email, read a job board or touch a real database by mistake.
import net from "node:net";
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
