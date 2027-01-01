import type { Opportunity } from "./store";

/**
 * How to apply for one listing: the way it asks for, and nothing else. By email only when the post
 * itself gives an address for that; on their application form, a marketplace's own page or the
 * listing's page otherwise. An address that's in the post for another reason (reporting fraud, a
 * disability accommodation, the privacy officer) is never used, and a marketplace's listing is never
 * answered outside it. The post is somebody else's text: it's read here, not obeyed.
 */

export type Channel = "email" | "link";

export interface Route {
  channel: Channel;
  /** what it goes through: their mailbox, their application form, a marketplace's bid box, or the listing's page */
  via: "email" | "form" | "marketplace" | "page";
  to: string | null;
  /** asked: it asks for applications at that address in so many words. given: it only names it */
  sure: "asked" | "given" | null;
  /** other addresses it also asks for applications at: which one is meant is yours to say */
  others: string[];
  /** in words, for the page */
  how: string;
}

/** Careers pages with an application form of their own. */
const FORMS =
  /(^|\.)(greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|recruitee\.com|keka\.com|personio\.(de|com)|smartrecruiters\.com|breezy\.hr|teamtailor\.com|bamboohr\.com|rippling\.com|gem\.com|jobvite\.com|pinpointhq\.com|comeet\.com|join\.com|careers-page\.com|applytojob\.com|myworkdayjobs\.com|workday\.com|icims\.com|myworkdaysite\.com|oraclecloud\.com|eightfold\.ai|darwinbox\.(?:com|in)|avature\.net|phenompeople\.com|talentbrew\.com|radancy\.(?:com|net)|successfactors\.(?:com|eu)|taleo\.net|dayforcehcm\.com|zohorecruit\.(com|in|eu))$/i;

/** Work goes through these places' own pages: their rules don't allow it any other way. */
const MARKETS: [RegExp, string][] = [
  [/(^|\.)upwork\.com$/i, "Upwork"],
  [/(^|\.)freelancer\.(com|in|co\.uk|ca|com\.au)$/i, "Freelancer"],
  [/(^|\.)guru\.com$/i, "Guru"],
  [/(^|\.)peopleperhour\.com$/i, "PeoplePerHour"],
  [/(^|\.)fiverr\.com$/i, "Fiverr"],
  [/(^|\.)toptal\.com$/i, "Toptal"],
  [/(^|\.)contra\.com$/i, "Contra"],
  [/(^|\.)workana\.com$/i, "Workana"],
  [/(^|\.)truelancer\.com$/i, "Truelancer"],
  [/(^|\.)twine\.net$/i, "Twine"],
  [/(^|\.)malt\.[a-z.]{2,6}$/i, "Malt"],
  [/(^|\.)99designs\.[a-z.]{2,6}$/i, "99designs"],
  [/(^|\.)codeable\.io$/i, "Codeable"],
  [/(^|\.)arc\.dev$/i, "Arc"],
  [/(^|\.)usebraintrust\.com$/i, "Braintrust"],
  [/(^|\.)flexiple\.com$/i, "Flexiple"],
  [/(^|\.)gun\.io$/i, "Gun.io"],
  [/(^|\.)lemon\.io$/i, "Lemon.io"],
];

const hostOf = (url: string | null | undefined): string => {
  try {
    return url ? new URL(url).hostname.toLowerCase() : "";
  } catch {
    return "";
  }
};
export const marketplaceOf = (o: Pick<Opportunity, "url" | "applyUrl">): string | null => {
  for (const host of [hostOf(o.applyUrl), hostOf(o.url)]) for (const [re, name] of MARKETS) if (host && re.test(host)) return name;
  return null;
};

const EMAIL = /(?<![A-Z0-9._%+-])[A-Z0-9][A-Z0-9._%+-]{0,63}@[A-Z0-9][A-Z0-9-]{0,62}(?:\.[A-Z0-9-]{1,63}){0,5}\.[A-Z]{2,24}(?![A-Z0-9-])/gi;
/** Made-up addresses, ones that take no answer, and names of pictures. */
const NOT_AN_ADDRESS = /(@example\.(com|org|net)$|@(your|the)?(company|domain|email)\.|^(no-?reply|do-?not-?reply|mailer-daemon|postmaster|webmaster|unsubscribe|abuse|privacy|dpo|gdpr|legal|compliance|security|fraud|accommodations?|accessibility)([.+_-]|@)|\.(png|jpe?g|gif|svg|webp)$)/i;
/** In the post for another reason than applying. */
const ELSEWHERE =
  /\b(?:(?:do not|don['’]?t|never) (?:e-?mail|contact|write|send|reach)|accommodat\w*|disabilit\w*|accessib\w*|assistive|fraud\w*|scam\w*|phish\w*|impersonat\w*|suspicious|abuse|privacy|personal data|data protection|gdpr|ccpa|unsubscribe|press|media (?:inquir|enquir)\w*|security (?:issue|vulnerab)\w*|legitimate|official (?:e-?mails?|communications?)|only (?:come|comes|contact|email|use|uses)\b[^.]{0,30}\bfrom|(?:e-?mails?|messages) (?:only )?(?:come|sent) from|never ask|staffing (?:firms?|agenc\w+)|third[- ]party recruiters?|recruitment agencies)\b/i;
/** It's about applying: what to send, or that one should. */
const APPLYING =
  /\b(?:appl(?:y|ying|ications?|icants?)|cvs?|r[ée]sum[ée]s?|portfolios?|proposals?|quot(?:e|es|ation)|bids?|cover letters?|samples?|interested|candidates?|(?:your|some|recent|past|previous) (?:work|projects?|experience|background|details|profile|github|linkedin|rates?|availability|examples?)|examples? of|why you|about (?:yourself|you))\b/i;
const SENDING = /\b(?:send|e-?mail|mail|write|message|submit|forward|drop|shoot|ping|contact|reach (?:out|me|us)|get in touch|reply|respond|hit (?:me|us) up)\b/i;
/** "Email me at …", "shoot us a note: …": what comes right before the address. */
const WRITE_TO = /\b(?:e-?mail|mail|write|reach (?:out|me|us)|message|ping|shoot|drop|send)\b[^.!?\n]{0,60}$/i;
/** Mailboxes whose name says they're for this. */
const FOR_THIS = /^(?:jobs?|careers?|hiring|hire|hr|recruit(?:ing|ment|ers?)?|talent|apply|applications?|work(?:withus)?|join(?:us)?|people|freelanc(?:e|ers?|ing)|contract(?:s|ors?)?|projects?|vendors?|proposals?|rfp|tenders?|collab(?:orate|oration)?)(?:[.+_-]|$)/i;

/** The sentence or line an address stands in, with the one before it when it stands alone. */
function around(text: string, from: number, to: number): string {
  /** where its last sentence or line begins */
  const last = (s: string) => Math.max(s.lastIndexOf("\n") + 1, ...[". ", "! ", "? "].map((x) => (s.includes(x) ? s.lastIndexOf(x) + 2 : 0)));
  const before = text.slice(Math.max(0, from - 260), from);
  const after = text.slice(to, to + 220);
  const start = last(before);
  const end = /\n|[.!?](?:\s|$)/.exec(after)?.index ?? after.length;
  // "How to apply:" on a line of its own, then the address
  if (before.slice(start).trim().length < 12) {
    const earlier = before.slice(0, start).trimEnd();
    return `${earlier.slice(last(earlier))} ${before.slice(start)}${text.slice(from, to)}${after.slice(0, end)}`;
  }
  return `${before.slice(start)}${text.slice(from, to)}${after.slice(0, end)}`;
}

interface Address {
  to: string;
  sure: "asked" | "given";
  rank: number;
}

/** The addresses a post gives that may be for applying, best first. */
export function addressesIn(text: string): Address[] {
  const best = new Map<string, Address>();
  let seen = 0;
  for (const m of text.matchAll(EMAIL)) {
    if (++seen > 40) break;
    const to = m[0];
    if (NOT_AN_ADDRESS.test(to)) continue;
    const said = around(text, m.index, m.index + to.length);
    if (ELSEWHERE.test(said)) continue;
    const words = said.replace(to, " ");
    const named = FOR_THIS.test(to.split("@")[0]);
    const asked =
      (APPLYING.test(words) && (SENDING.test(words) || /\b(?:apply|applications?|interested)\b/i.test(words))) ||
      (named && SENDING.test(words)) ||
      (WRITE_TO.test(said.slice(0, said.indexOf(to))) && !/\bquestions?\b/i.test(words));
    const a: Address = { to, sure: asked ? "asked" : "given", rank: (asked ? 2 : 0) + (named ? 1 : 0) };
    const had = best.get(to.toLowerCase());
    if (!had || had.rank < a.rank) best.set(to.toLowerCase(), a);
  }
  return [...best.values()].sort((a, b) => b.rank - a.rank);
}

/** How to apply for this one. */
export function channelFor(o: Pick<Opportunity, "description" | "source" | "url"> & Partial<Pick<Opportunity, "applyUrl">>): Route {
  const at = { url: o.url, applyUrl: o.applyUrl ?? null };
  const market = marketplaceOf(at);
  const none = { channel: "link" as const, to: null, sure: null, others: [] };
  if (market) return { ...none, via: "marketplace", how: `Offers go on ${market}'s own page: paste this there. ColdDoor never places a bid, buys credits or accepts terms for you.` };
  const form = [hostOf(at.applyUrl), hostOf(at.url)].some((h) => h && FORMS.test(h));
  const found = addressesIn(o.description);
  const first = found[0];
  // with an application form of their own, only an address they ask for applications at comes before it
  if (first && (first.sure === "asked" || !form)) {
    const others = first.sure === "asked" ? found.slice(1).filter((x) => x.sure === "asked").map((x) => x.to) : [];
    return {
      channel: "email",
      via: "email",
      to: first.to,
      sure: first.sure,
      others,
      how:
        first.sure === "asked"
          ? `The post asks for an email to ${first.to}.${others.length ? ` It also names ${others.join(" and ")}: check which one is for this.` : ""}`
          : `The post gives ${first.to} as its contact. Check that it's meant for this before you send.`,
    };
  }
  if (form) return { ...none, via: "form", how: "Apply on their own application form: paste this into it. ColdDoor doesn't fill it in or submit it for you." };
  return { ...none, via: "page", how: "Apply on the project's own page: paste this into its form or message box." };
}
