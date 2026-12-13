import { getText } from "../http";
import { decodeEntities, stripTags } from "../text";

/**
 * Google-for-Jobs markup: many careers pages describe each opening as a schema.org
 * JobPosting in a JSON-LD script so search engines can list it. Reading that markup is
 * how search engines and aggregators index jobs, and we only read pages robots.txt allows.
 */

export interface PostingLike {
  id: string;
  title: string;
  url: string;
  location: string;
  remoteFlag: boolean | null;
  postedAt: string | null;
  text: string;
  salary: string | null;
}

type Json = Record<string, unknown>;

function* walk(node: unknown): Generator<Json> {
  if (Array.isArray(node)) for (const n of node) yield* walk(n);
  else if (node && typeof node === "object") {
    const o = node as Json;
    const t = o["@type"];
    if (t === "JobPosting" || (Array.isArray(t) && t.includes("JobPosting"))) yield o;
    if (o["@graph"]) yield* walk(o["@graph"]);
    if (o.itemListElement) yield* walk(o.itemListElement);
    if (o.item) yield* walk(o.item);
  }
}

const str = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");

function placeOf(loc: unknown): string {
  const list = Array.isArray(loc) ? loc : loc ? [loc] : [];
  return list
    .map((l) => {
      const a = ((l as Json)?.address ?? l) as Json;
      if (typeof a === "string") return a;
      const parts = [a?.addressLocality, a?.addressRegion, a?.addressCountry && (typeof a.addressCountry === "string" ? a.addressCountry : (a.addressCountry as Json)?.name)]
        .map(str)
        .filter(Boolean);
      return parts.length ? parts.join(", ") : str(a?.name); // e.g. applicantLocationRequirements: { "@type": "Country", "name": "India" }
    })
    .filter(Boolean)
    .join(" / ");
}

function salaryOf(s: unknown): string | null {
  const o = s as Json | undefined;
  const v = o?.value as Json | undefined;
  const cur = str(o?.currency);
  const min = Number(v?.minValue ?? v?.value);
  const max = Number(v?.maxValue);
  if (!Number.isFinite(min) || min <= 0) return null;
  return `${cur ? `${cur} ` : ""}${min.toLocaleString("en-IN")}${Number.isFinite(max) && max > min ? `–${max.toLocaleString("en-IN")}` : ""}${v?.unitText ? ` / ${str(v.unitText).toLowerCase()}` : ""}`;
}

export function jobPostingsIn(html: string, pageUrl: string): PostingLike[] {
  const out: PostingLike[] = [];
  for (const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let data: unknown;
    try {
      data = JSON.parse(m[1].trim());
    } catch {
      continue;
    }
    for (const jp of walk(data)) {
      const title = stripTags(decodeEntities(str(jp.title)));
      if (!title) continue;
      const ident = jp.identifier as Json | string | undefined;
      const url = str(jp.url) || pageUrl;
      const id = (typeof ident === "object" ? str(ident?.value) : str(ident)) || url || title;
      const remote = str(jp.jobLocationType).toUpperCase() === "TELECOMMUTE" ? true : null;
      const applicant = placeOf(jp.applicantLocationRequirements);
      out.push({
        id,
        title,
        url,
        location: [placeOf(jp.jobLocation), remote ? `Remote${applicant ? ` (${applicant})` : ""}` : ""].filter(Boolean).join(" · "),
        remoteFlag: remote,
        postedAt: str(jp.datePosted) || null,
        text: stripTags(decodeEntities(str(jp.description))),
        salary: salaryOf(jp.baseSalary),
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------- robots.txt

const robotsCache = new Map<string, string[]>();

/** Disallow rules for "User-agent: *" on a domain (empty when there's no robots.txt). */
async function disallowed(domain: string): Promise<string[]> {
  if (robotsCache.has(domain)) return robotsCache.get(domain)!;
  let rules: string[] = [];
  try {
    const r = await getText(`https://${domain}/robots.txt`, { timeoutMs: 6000, maxBytes: 200_000, accept: "text/plain" });
    if (r.ok) {
      let applies = false;
      for (const raw of r.text.split(/\r?\n/)) {
        const line = raw.replace(/#.*/, "").trim();
        const [k, ...rest] = line.split(":");
        const key = k?.trim().toLowerCase();
        const val = rest.join(":").trim();
        if (key === "user-agent") applies = val === "*";
        else if (applies && key === "disallow" && val) rules.push(val);
      }
    }
  } catch {
    rules = [];
  }
  robotsCache.set(domain, rules);
  return rules;
}

export async function robotsAllows(domain: string, path: string): Promise<boolean> {
  const rules = await disallowed(domain);
  const p = path || "/";
  return !rules.some((r) => (r.endsWith("$") ? p === r.slice(0, -1) : p.startsWith(r.replace(/\*.*$/, ""))));
}
