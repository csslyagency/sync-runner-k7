import dns from "node:dns/promises";
import net from "node:net";
import { ycPagesAllowed } from "./ingest/names";

/**
 * The one door to other people's pages: ColdDoor's own name, timeouts, size caps, and no way in for a
 * link that shouldn't be followed. Job posts and pages are written by strangers, so every address, and
 * every one it redirects to, is checked first. No personal data is ever sent.
 */

/** What ColdDoor calls itself to every site it reads (every hiring system answers it; checked 23 Dec 2026). */
export const UA = "ColdDoor/1.0 (job discovery; https://colddoor.vercel.app)";

/** Sites whose terms or robots.txt keep programs out (docs/sources.md): never opened, whoever's link it is. */
const KEEP_OUT =
  /(^|\.)(?:linkedin\.com|lnkd\.in|indeed\.[a-z.]{2,6}|naukri\.com|hirist\.(?:tech|com)|iimjobs\.com|wellfound\.com|angel\.co|glassdoor\.[a-z.]{2,6}|cutshort\.io|instahyre\.com|foundit\.in|toptal\.com|contra\.com|arc\.dev|usebraintrust\.com|reddit\.com|x\.com|twitter\.com|remotive\.com|jooble\.org|upwork\.com|freelancer\.com|smartrecruiters\.com|personio\.(?:de|com)|techcrunch\.com|inc42\.com|crunchbase\.com)$/i;
const YC = /(^|\.)(?:ycombinator\.com|workatastartup\.com)$/i;
export const keptOut = (host: string): boolean => KEEP_OUT.test(host) || (YC.test(host) && !ycPagesAllowed());

const PRIVATE = new net.BlockList();
for (const [address, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3]] as const)
  PRIVATE.addSubnet(address, bits, "ipv4");
for (const [address, bits] of [["::", 127], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8]] as const) PRIVATE.addSubnet(address, bits, "ipv6");
export const isPrivateAddress = (ip: string): boolean => PRIVATE.check(ip, net.isIPv6(ip) ? "ipv6" : "ipv4");

const resolved = new Map<string, { out: boolean; at: number }>();
/** On the public internet: never this machine, a private network or a cloud's own address. */
async function leadsOut(u: URL): Promise<boolean> {
  if ((u.protocol !== "https:" && u.protocol !== "http:") || u.username || u.password) return false;
  const host = u.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
  if (net.isIP(host)) return !isPrivateAddress(host);
  if (!host.includes(".") || /\.(?:localhost|local|internal|home\.arpa)$/.test(host)) return false;
  const known = resolved.get(host);
  if (known && Date.now() - known.at < 300_000) return known.out;
  const found = await dns.lookup(host, { all: true }).catch(() => []); // a name that isn't there: the request itself will say so
  const out = found.every((a) => !isPrivateAddress(a.address));
  if (found.length) resolved.set(host, { out, at: Date.now() });
  return out;
}

/** At most `maxBytes` of an answer (what comes after is left unread). */
export async function readBody(res: Response, maxBytes: number): Promise<{ text: string; whole: boolean }> {
  const reader = res.body?.getReader();
  if (!reader) return { text: "", whole: true };
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return { text: new TextDecoder("utf-8").decode(Buffer.concat(chunks)), whole: true };
    chunks.push(value);
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return { text: new TextDecoder("utf-8").decode(Buffer.concat(chunks)), whole: false };
    }
  }
}

const REDIRECTS = 5;

export async function getText(
  url: string,
  { timeoutMs = 20_000, maxBytes = 3_000_000, accept = "text/html,application/xhtml+xml" } = {},
): Promise<{ ok: boolean; status: number; text: string; finalUrl: string }> {
  const nothing = { ok: false, status: 0, text: "", finalUrl: url };
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    let at = new URL(url);
    for (let hop = 0; hop <= REDIRECTS; hop++) {
      if (keptOut(at.hostname) || !(await leadsOut(at))) return nothing;
      const res = await fetch(at.href, { headers: { "User-Agent": UA, Accept: accept, "Accept-Language": "en" }, redirect: "manual", signal });
      const next = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
      if (!next) return { ok: res.ok, status: res.status, text: (await readBody(res, maxBytes)).text, finalUrl: at.href };
      await res.body?.cancel();
      at = new URL(next, at);
    }
    return nothing;
  } catch {
    return nothing;
  }
}

export async function getJson<T>(url: string, opts: { timeoutMs?: number } = {}): Promise<T | null> {
  const r = await getText(url, { timeoutMs: opts.timeoutMs ?? 45_000, maxBytes: 40_000_000, accept: "application/json" });
  if (!r.ok) return null;
  try {
    return JSON.parse(r.text) as T;
  } catch {
    return null;
  }
}

/** YC pages are Inertia apps: the data sits in a data-page="{...}" attribute. */
export function inertiaProps<T = Record<string, unknown>>(html: string): T | null {
  const m = /data-page="([^"]+)"/.exec(html);
  if (!m) return null;
  const json = m[1]
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
  try {
    return (JSON.parse(json) as { props: T }).props;
  } catch {
    return null;
  }
}
