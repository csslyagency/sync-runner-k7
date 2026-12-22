/**
 * What to look at before a written text goes out under someone's name: figures, links and skills
 * that nothing backs up, and notes that were left in it. Rules only, so the same text always gets
 * the same answer. For a text you send yourself they're a warning; one of them is enough to keep a
 * text from ever going by itself.
 */

/**
 * Figures in the text that appear in neither the business profile nor the post: years, amounts,
 * percentages, counts.
 */
export function unbackedFigures(body: string, sources: string): string[] {
  const norm = (s: string) => s.toLowerCase().replace(/(\d),(\d)/g, "$1$2");
  const known = norm(sources);
  const found = norm(body).match(/[$€£₹]?\s?\d[\d.]*\s?(k|m|%|\+)?(\s?(years?|yrs?|months?|weeks?|days?|hours?|hrs?|projects?|clients?|apps?|people|engineers|developers|usd|eur|gbp|inr|lpa|lakh|crore|per hour|\/h(ou)?r|an hour))?/gi) ?? [];
  const out: string[] = [];
  for (const raw of found) {
    const f = raw.trim();
    const digits = /\d[\d.]*/.exec(f)![0].replace(/\.$/, "");
    if (Number(digits) <= 3 && !/[$€£₹%k]|years?|usd|eur|inr/i.test(f)) continue; // "2 weeks", "1 call", "3 steps": ordinary
    if (/^(19|20)\d{2}$/.test(digits) && known.includes(digits)) continue;
    if (!known.includes(digits)) out.push(f);
  }
  return [...new Set(out)].slice(0, 8);
}

const LINK = /(?:https?:\/\/|www\.)[^\s<>()"']{3,200}|(?<![\p{L}\p{N}@._-])[a-z0-9][a-z0-9-]{0,62}(?:\.[a-z0-9-]{1,40}){0,3}\.(?:com|org|net|io|dev|ai|co|app|me|in|uk|de|eu|studio|agency|design|tech|xyz|site|info|biz|link|page|cloud|sh|gg|ly|to)(?:\/[^\s<>()"']{0,160})?(?![\p{L}\p{N}])/giu;
const ADDRESS = /(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}][\p{L}\p{N}._%+-]{0,63}@[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63}){1,5}/giu;
/** Names with a dot in them that aren't addresses of anything. */
const NOT_A_LINK = /^(?:node|next|vue|nuxt|express|react|three|d3|chart|socket|ember|backbone|asp|e|i|vs|p)\.(?:js|net|io|e|g|s)$/i;
const bare = (s: string) => s.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[.,;:!?/]+$/, "");

/** Links and addresses in the text that aren't in the profile. `post`: they're from the post, which may have planted them. */
export function strangeLinks(body: string, profile: string, post: string): { link: string; post: boolean }[] {
  const mine = profile.toLowerCase();
  const theirs = post.toLowerCase();
  const seen = new Map<string, { link: string; post: boolean }>();
  for (const m of [...(body.match(ADDRESS) ?? []), ...(body.match(LINK) ?? [])]) {
    const key = bare(m);
    if (!key || seen.has(key) || NOT_A_LINK.test(key) || mine.includes(key)) continue;
    seen.set(key, { link: m.replace(/[.,;:!?]+$/, ""), post: theirs.includes(key) });
  }
  return [...seen.values()].slice(0, 6);
}

const NOTE = /\[(?:ADD|TODO|YOUR|INSERT|NAME|COMPANY|CLIENT|LINK|X)\b[^\]\n]{0,300}\]?|\{\{[^}\n]{0,80}\}\}|<(?:your|insert|add|name|link)[^>\n]{0,80}>|\blorem ipsum\b/i;
/** A note to yourself, or a gap that was never filled in. */
export const leftNote = (text: string): string | null => NOTE.exec(text)?.[0].slice(0, 160) ?? null;

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Skills the post asks for, that aren't in the profile, and that the text names all the same. */
export function unbackedSkills(body: string, missing: string[]): string[] {
  return missing.filter((s) => !/\d+\+? years?/.test(s) && s.length > 1 && new RegExp(`(?<![\\p{L}\\p{N}])${escaped(s)}(?![\\p{L}\\p{N}])`, "iu").test(body)).slice(0, 5);
}

/** All of it, as sentences. Figures are kept apart (they have their own line on the page). */
export function textChecks(t: { subject: string; body: string }, k: { profile: string; post: string; missing: string[] }): string[] {
  const all = `${t.subject}\n${t.body}`;
  const out: string[] = [];
  const note = leftNote(all);
  if (note) out.push(`There's a note left in it: ${note}`);
  for (const l of strangeLinks(all, k.profile, k.post)) out.push(l.post ? `It has a link from the post: ${l.link}. Keep it only if it belongs there.` : `It has a link that's in neither your profile nor the post: ${l.link}`);
  const skills = unbackedSkills(all, k.missing);
  if (skills.length) out.push(`It names ${skills.join(", ")}, which the post asks for and your profile doesn't have. That's fine if it says so plainly.`);
  return out;
}
