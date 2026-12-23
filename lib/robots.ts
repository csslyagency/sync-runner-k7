import { getText } from "./http";

/**
 * What a site's robots.txt lets ColdDoor read, by the standard (RFC 9309): the group that names it,
 * else the one for everybody; the longest rule that fits wins, and "allow" on a tie. A site without the
 * file may be read; one whose file can't be fetched for a fault of its own may not, this time.
 */

export interface RobotsRule {
  allow: boolean;
  path: string;
}

export function robotsRules(text: string, me = "colddoor"): RobotsRule[] {
  const groups: { agents: string[]; rules: RobotsRule[] }[] = [];
  let naming = false; // several names in a row share one group
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(user-agent|allow|disallow)\s*:([^#]*)/i.exec(line);
    if (!m) continue;
    const value = m[2].trim();
    if (/^user/i.test(m[1])) {
      if (!naming) groups.push({ agents: [], rules: [] });
      groups[groups.length - 1].agents.push(value.toLowerCase());
      naming = true;
    } else {
      naming = false;
      if (value) groups[groups.length - 1]?.rules.push({ allow: /^a/i.test(m[1]), path: value });
    }
  }
  const mine = groups.filter((g) => g.agents.includes(me));
  return (mine.length ? mine : groups.filter((g) => g.agents.includes("*"))).flatMap((g) => g.rules);
}

/** `*` stands for anything, a final `$` for the end of the address. */
function fits(pattern: string, path: string): boolean {
  const toEnd = pattern.endsWith("$");
  const parts = (toEnd ? pattern.slice(0, -1) : pattern).split("*");
  if (!path.startsWith(parts[0])) return false;
  let at = parts[0].length;
  for (const [i, part] of parts.entries()) {
    if (i === 0) continue;
    if (toEnd && i === parts.length - 1) return path.length - part.length >= at && path.endsWith(part);
    const next = path.indexOf(part, at);
    if (next < 0) return false;
    at = next + part.length;
  }
  return !toEnd || at === path.length;
}

export function allowedBy(rules: RobotsRule[], path: string): boolean {
  let best: RobotsRule | null = null;
  for (const r of rules)
    if (fits(r.path, path) && (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow))) best = r;
  return best?.allow ?? true;
}

const files = new Map<string, Promise<RobotsRule[]>>();

export async function robotsAllows(domain: string, path: string): Promise<boolean> {
  let rules = files.get(domain);
  if (!rules) {
    rules = getText(`https://${domain}/robots.txt`, { timeoutMs: 6000, maxBytes: 500_000, accept: "text/plain" }).then((r) =>
      r.ok ? robotsRules(r.text) : r.status === 0 || r.status >= 500 ? [{ allow: false, path: "/" }] : [],
    );
    if (files.size > 5000) files.clear();
    files.set(domain, rules);
  }
  return allowedBy(await rules, path || "/");
}

/** Whether a page may be opened, by its whole address. */
export async function mayRead(url: string): Promise<boolean> {
  try {
    const u = new URL(url);
    return await robotsAllows(u.host, u.pathname + u.search);
  } catch {
    return false;
  }
}
