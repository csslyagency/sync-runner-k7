import { modeOf, permitIn, whoIn, type WorkMode } from "../freelance/facts";
import { countryName, hoursApart, openTo, placesIn, zoneIn, type Country, type Places } from "../places";
import { asked, denied, NO, plainly, refuses } from "./refusal";

/**
 * Who may take a job, going by what the listing itself says: where they must be, what right to work
 * it asks for, whether it helps with a visa, and on what terms it takes people abroad. The words that
 * say so are kept beside every finding, so each can be checked. "Remote" alone says nothing about
 * where you may be, and a board's own label ("Anywhere in the World") counts only until the post says
 * otherwise: many boards put it on every remote role. No AI and no lookups; a post is somebody else's
 * text, read here and never followed.
 */

export const TAGS = {
  worldwide: "Worldwide remote",
  countries: "Country-specific remote",
  apac: "Open to Asia-Pacific",
  europe: "Open to Europe",
  employee: "Employs people abroad",
  contractor: "Contractors abroad",
  freelancer: "Freelancers abroad",
  agency: "Agencies accepted",
  eor: "Employer of Record",
  visa: "Visa sponsorship",
  relocation: "Relocation needed",
  residents: "Residents only",
  permit: "Right to work needed",
  citizens: "Citizens only",
  restricted: "Limited to some places",
  unknown: "Doesn't say who may apply",
} as const;
export type Tag = keyof typeof TAGS;

export interface OpenTo {
  mode: WorkMode | null;
  /** open to people anywhere, in so many words */
  anywhere: boolean;
  /** the countries you must be in; empty when it doesn't say */
  only: Country[];
  /** those places, as it names them */
  onlySaid: string;
  /** the countries it says it can't take people from */
  except: Country[];
  /** a town it names beside "remote", which says where the office is and not where you may be */
  town: string;
  townIn: Country[];
  /** countries its location names while the text says otherwise, and what the text says: to ask about, not to go by */
  doubt: { in: Country[]; say: string } | null;
  /** an office job that says some may do it from home, in its own words */
  homeToo: string;
  /** a right to work, a citizenship or a clearance it asks for, as it says it */
  permit: string | null;
  permitIn: Country[];
  /** nothing but that country's citizens (or people cleared by it) */
  citizens: boolean;
  /** help with a visa: offered, or ruled out */
  visa: "yes" | "no" | null;
  /** help with moving is offered (which says nothing about a visa) */
  moving: boolean;
  zone: { from: number; to: number; overlap: number | null; name: string } | null;
  who: "individuals" | "companies" | "employees" | null;
  tags: Tag[];
  /** the words behind each tag, and the ones that rule out help with a visa, or people from some country */
  said: Partial<Record<Tag | "novisa" | "except", string>>;
}

export interface OpenPost {
  title: string;
  text: string;
  location: string;
  /** the job search's own column ("Remote (US)"); null when it isn't remote or doesn't say */
  remote?: string | null;
  /** every country a source lists, when it lists them apart (a long list isn't shown in `location`) */
  places?: string[];
  client?: string;
  /** contract, freelance…: as its source labels it */
  employment?: string;
}

const words = (s: string, max = 150): string => s.replace(/\s+/g, " ").trim().slice(0, max);
/** The words around a finding, whole ones only and within its sentence: "We employ people abroad through an employer of record". */
export function around(text: string, at: number, length: number, room = 40): string {
  const before = text.slice(Math.max(0, at - room), at);
  const start = Math.max(before.lastIndexOf(". "), before.lastIndexOf("\n"), before.lastIndexOf("! "), before.lastIndexOf("? "));
  const lead = start >= 0 ? before.slice(start + 1) : at > room ? before.slice(before.search(/\s/) + 1) : before;
  const after = text.slice(at + length, at + length + room);
  const end = after.search(/[.!?](?:\s|$)|\n/);
  const tail = end >= 0 ? after.slice(0, end) : after.length < room ? after : after.slice(0, Math.max(0, after.lastIndexOf(" ")));
  return words(lead + text.slice(at, at + length) + tail);
}

// ---------------------------------------------------------------- a place in a sentence

/** Up to where a list of places runs: the rest of the sentence, without what no place name has in it. */
const TAIL = "([^.;:|\\n!?()]{2,150}(?:\\bU\\.S\\.?A?\\.?[^.;:|\\n!?()]{0,60})?)";
/** Said of people: who may apply, or where you'd have to be. */
const LIMITS: RegExp[] = [
  new RegExp(`\\b(?:must|need(?:s|ed)? to|have to|has to|should|required to|you(?:'ll|’ll| will)|expected to|requires? (?:you|candidates|applicants) to) (?:\\w+ ){0,3}?(?:be )?(?:currently |physically |legally |permanently |already ){0,2}(?:based|located|living|live|reside|residing|residents?|situated|domiciled|work(?:ing)? remotely) (?:and \\w+ )?(?:in|within|inside|of|from)\\b ${TAIL}`, "iu"),
  new RegExp(`\\b(?:only|open(?: only)?|limited|restricted|available|exclusive(?:ly)?)\\b (?:\\w+ ){0,3}?(?:to |for |from |considering |accepting |hiring |hire |employ )?(?:\\w+ ){0,2}?(?:candidates|applicants|contractors|freelancers|people|residents|individuals|employees|talent|those|professionals|engineers|developers|teams|companies|agencies)(?: (?:who|that)(?: are)?(?: currently| already| legally| permanently)?| currently| already)?(?: based| located| living| live| residing| reside| resident)?(?: anywhere)? (?:in|from|within|of) ${TAIL}`, "iu"),
  new RegExp(`\\b(?:looking for|seeking|interested in|consider(?:ing)?|accept(?:ing)?|hiring|to hire) (?:\\w+ ){0,3}?(?:someone|somebody|candidates|applicants|people|individuals|engineers|developers|talent) (?:who (?:is|are) )?(?:based|located|living|residing|resident)(?: anywhere)? (?:in|within) ${TAIL}`, "iu"),
  new RegExp(`\\b(?:fully|completely|100%|entirely)?[- ]?(?:remote|remotely|work(?:ing)? remotely|work(?:ing)? from (?:home|anywhere)|working|home[- ]based|home office)(?: friendly| eligible| role| position| work)?,? (?:but )?(?:from )?(?:anywhere )?(?:with)?in (?!a\\b|an\\b|our\\b|your\\b|this\\b|any\\b|every\\b|which\\b|different\\b|multiple\\b|many\\b|the (?:office|team|field|world|future|same|areas?|following)\\b|\\d)${TAIL}`, "iu"),
  new RegExp(`\\banywhere (?:with)?in (?!the world\\b|a\\b|our\\b)${TAIL}`, "iu"),
  new RegExp(`\\b(?:we (?:can|are able to|currently|only|can only|may only)|able to|can only|only) (?:\\w+ )?(?:hire|employ|engage|contract|accept|consider) (?:\\w+ ){0,4}?(?:in|within|from|based in|located in)(?: the following(?: countries| states| locations)?:?)? ${TAIL}`, "iu"),
  new RegExp(`\\b(?:cannot|can(?:'|’)t|unable to|not able to|do(?:es)? not|don(?:'|’)t|won(?:'|’)t|not (?:accepting|considering|open to)) [^.;:|\\n]{0,60}?\\boutside(?: of)? (?!the box\\b)${TAIL}`, "iu"),
  new RegExp(`\\b(?:eligible|supported|approved|permitted)(?: remote| hiring)? (?:countries|locations|states|regions)(?: include)?:? ${TAIL}`, "iu"),
  new RegExp(`\\b(?:position|role|job|opportunity) (?:is|will be) (?:only )?(?:open|available|based|located) (?:only )?(?:to (?:\\w+ ){0,3})?(?:in|within|from) ${TAIL}`, "iu"),
  new RegExp(`\\b(?:candidates|applicants|contractors|freelancers) (?:must|should|need to|have to) (?:be )?(?:based|located|reside|live|residing|living) (?:in|within) ${TAIL}`, "iu"),
  new RegExp(`\\b(?:candidates|applicants|applications|contractors|people|those|anyone|residents) (?:\\w+ ){0,3}?outside(?: of)? ([^.;:|\\n!?()]{2,60}?) (?:will |are |is |can)?${NO}\\b`, "iu"),
];
/** "As a senior engineer based in Poland, you'll…": said of whoever gets the job. */
LIMITS.splice(1, 0, new RegExp(`\\bAs (?:a|an|our|the) [^.;:\\n]{3,90}?,? based in ([^.;:|\\n!?()]{2,60})`, "u"));
/** "Based in Singapore, South Korea or Japan, with…", on a line of its own among what's asked for. */
const BASED_IN_ONE = new RegExp(`(?:^|\\n|[•*·-]\\s|[a-z)] )Based in (?=[^.;:\\n]{0,140}\\bor\\b)${TAIL}`, "u");
/** "Must work onsite in Madrid", "a hybrid role … from our downtown Boston office": an office the text names. */
const AT_OFFICE: RegExp[] = [
  /\b(?:[Oo]n-?[Ss]ite|ONSITE|[Ii]n[- ][Pp]erson|[Ii]n[- ][Oo]ffice|[Hh]ybrid)\b[^.;:\n]{0,45}? (?:in|at|from|out of) (?:our |the |its )?(?:[a-z]+ )?(\p{Lu}[^.;:|\n!?()]{1,50})/u,
  /\b(?:[Ww]ork(?:ing)?|based|days?(?: (?:a|per) week)?|present|presence)(?: \w+){0,4}? (?:from|in|at|out of) (?:our|the) (?:[a-z]+ )?(\p{Lu}[\p{L}.' -]{1,40}?) (?:[Oo]ffices?|[Hh]ub|[Hh]eadquarters|HQ|[Ss]tudio|[Cc]ampus|[Ll]ab)\b/u,
];
/** "This opportunity is Hybrid": the role itself, whatever its board ticked. */
const ROLE_AT_OFFICE = /\b(?:this|the) (?:role|position|opportunity|job) (?:is|will be) (?:a |an )?(?:fully |primarily |mostly )?(?:hybrid|on-?site|in[- ](?:office|person))\b(?![^.\n]{0,40}\bremote\b)/i;
/** "The role is based in office in Riyadh", under a location in India. */
const ROLE_BASED = /\b(?:[Tt]he|[Tt]his) (?:role|position|job) is based (?:in|at|out of|from) (?:(?:the |our )?offices? in )?(\p{Lu}[^.;:|\n!?()]{1,50})/u;
/** "This is a remote role. We hire globally": beats the country its board files it under. */
const WORLD_ROLE = /\b(?:this (?:is a|role is|position is|job is)|fully|100%) (?:fully |100% )?remote(?: (?:role|position|job|opportunity))?[.,;:]?\s+(?:and |where |so )?(?:we )?(?:\w+ ){0,2}?(?:hire|hiring|recruit\w*|employ) (?:\w+ ){0,2}?(?:globally|worldwide|from anywhere|in any country|all over the world)\b/i;
/** A line ColdDoor's own readers write when a source lists many countries (lib/ingest/boards.ts). */
export const OPEN_LINE = /^Open to people in: ([^\n]+)$/m;

/** "US only", "Must be US-based", "UK residents only", "Only US and Canadian applicants". */
const P = "(U\\.?S\\.?A?\\.?|UK|U\\.K\\.|EU|EEA|UAE|EMEA|LATAM|APAC|ANZ|North America|Latin America|South America|Europe|Asia|India|Canada|Germany|Australia|Mexico|Brazil|United States|United Kingdom|Ireland|Spain|Poland|Portugal|Netherlands|France|Italy|Singapore|Japan|Israel)";
const SHORT: RegExp[] = [
  new RegExp(`(?<![A-Za-z])${P}(?:[- ](?:based|citizens?|residents?|persons?|nationals?|candidates|applicants|locations?|remote|states|timezones? excluded))?[- ](?:only|required)\\b`, "u"),
  new RegExp(`\\b[Mm]ust be (?:a )?${P}[- ]?(?:based|residents?)\\b`, "u"),
  new RegExp(`\\b[Oo]nly (?:for |to |in |within |open to )?(?:the )?${P}\\b(?! (?:business |working )?(?:hours|time|holidays|dollars))`, "u"),
  new RegExp(`(?<![A-Za-z])${P} ?[-–] ?[Rr]emote\\b`, "u"),
  new RegExp(`\\b(?:[Rr]emote|REMOTE) ?(?:[-–,(/|]|in the|within the|in|within) ?${P}(?![A-Za-z])(?! ?(?:or|and|/|,|&) ?(?:anywhere|worldwide|global))`, "u"),
];
const DEMONYMS: Record<string, string> = { american: "US", canadian: "Canada", mexican: "Mexico", british: "UK", european: "Europe", indian: "India", australian: "Australia", german: "Germany", brazilian: "Brazil", irish: "Ireland", dutch: "Netherlands", french: "France", spanish: "Spain", polish: "Poland" };
const global = new Map<RegExp, RegExp>();
/** Everywhere a pattern is found, not only the first time. */
function all(re: RegExp, text: string): IterableIterator<RegExpExecArray> {
  let g = global.get(re);
  if (!g) global.set(re, (g = new RegExp(re.source, `${re.flags}g`)));
  return text.matchAll(g);
}
/** The first place where it holds and isn't denied: "Not open to candidates from India" says nothing of where you may be from. */
function holds(re: RegExp, text: string): RegExpExecArray | null {
  for (const m of all(re, text)) {
    const lead = m[1] ? m[0].slice(0, Math.max(0, m[0].lastIndexOf(m[1]))) : m[0];
    if (!denied(text.slice(Math.max(0, m.index - 80), m.index)) && (/\boutside\b/i.test(lead) || !refuses(lead))) return m;
  }
  return null;
}
const ONLY_PEOPLE = /\b[Oo]nly ((?:[A-Z][\w.]+(?:, | and | or | & |\/)?){1,4}) ?(?:applicants|candidates|residents|citizens|nationals)\b/u;

/** "We can't hire in India", "not open to candidates from Russia". */
const REFUSED = new RegExp(`\\b${NO}\\b([^.;:,|\\n!?()]{0,40}?)\\b(?:hir(?:e|ing)|employ(?:ing)?|engag(?:e|ing)|contract with|accept(?:ing)?|consider(?:ing)?|open|available|eligible|support(?:ed)?|work with|looking|recruit(?:ing)?|onboard)\\b([^.;:|\\n!?()]{0,60}?)\\b(?:in|from|within|of)(?: (?:the following|these|certain|some)(?: \\w+){0,2}:?)? ${TAIL}`, "giu");
/** "Applicants from India will not be considered". */
const TURNED_AWAY = new RegExp(`\\b(?:candidates|applicants|applications|residents|people|those|contractors|freelancers)\\b([^.;:|\\n!?()]{0,30}?)\\b(?:in|from|of) ([^.;:|\\n!?()]{2,80}?) (?:will |are |is |can)?${NO}\\b(?: be)?(?: \\w+){0,2}? (?:considered|accepted|eligible(?! for (?!th(?:is|e) |hir|employ|consider))|able to (?:apply|join|work)|apply|supported|hired|possible)\\b`, "giu");
/** "Anywhere in the world except Iran", "Europe (excluding Germany)". */
const BUT_FOR = new RegExp(`\\b(?:excluding|except(?: for)?|with the exception of|other than)((?: (?:candidates|applicants|residents|people|those))?(?: (?:in|from|of|based in|located in))?) ${TAIL}`, "giu");
/** …when that's said of where the work may be done or who may apply, and not of the insurance. */
const OF_PLACES = /\b(?:world\w*|global\w*|anywhere|countr(?:y|ies)|remote\w*|hir(?:e|ing)|candidates|applicants|open|locations?|regions?|europe\w*|eu|eea|emea|latam|apac|asia|americas?|states|located|based|resid\w*|liv(?:e|ing))\b(?![^]*\b(?:benefits?|insurance|holidays?|customers?|clients?|users?|ship\w*|sell\w*|offices?)\b)/i;
/** What isn't about where somebody may be from, or is a no to a no: "can't hire outside", "can't wait to hire", "not sponsor visas in". */
const ABOUT_ELSE = /\b(?:outside|without|unless|only|just|wait|hesitate|sponsor\w*|visas?|relocat\w*|authori\w*|permits?|agenc\w*|recruiters?|third|c2c|customers?|clients?|users?|benefits?|bonus\w*|equity|insurance|overtime|holidays?|pto|leave|pay\w*|tax\w*)\b|n(?:'|’)t\b|\bnot\b/i;
/** "…candidates in the UK who require sponsorship": some of them, not the country. */
const SOME_OF_THEM = /\b(?:who|that|without|requir\w*|need\w*|sponsor\w*|visas?|authori\w*)\b/i;
const SO_FAR = /\s*(?:,\s*)?\b(?:but|however|though|although|while|whereas|unless|because|due|as|at|for|since|so|we|you|with|where)\b.*$/isu;
/**
 * The countries a listing says it can't take people from. Only whole countries or regions it names right there:
 * "not available in California" says nothing about the rest of the country.
 */
function leftOutIn(text: string): { countries: Country[]; said: string } | null {
  const countries = new Set<Country>();
  let said = "";
  const take = (raw: string, quote: string) => {
    const list = raw.replace(/^\s*(?:\w+ ){0,3}?(?:countries|locations|regions|places)(?: (?:such as|like|including))?:? /i, "").replace(SO_FAR, "");
    const { named } = placesSaid(list);
    const first = list.toLowerCase().replace(/^\W*(?:the )?/, "");
    if (SOME_OF_THEM.test(list) || !named.some((n) => first.startsWith(n.toLowerCase().replace(/^the /, "")))) return;
    const whole = named.filter(isCountryOrRegion).flatMap((n) => placesIn(n).countries);
    if (!whole.length) return;
    for (const c of whole) countries.add(c);
    said ||= words(quote);
  };
  for (const m of text.matchAll(REFUSED)) if (!ABOUT_ELSE.test(m[1]) && !ABOUT_ELSE.test(m[2]) && !denied(text.slice(Math.max(0, m.index - 40), m.index))) take(m[3], m[0]);
  for (const m of text.matchAll(TURNED_AWAY)) if (!ABOUT_ELSE.test(m[1]) && !ABOUT_ELSE.test(m[2])) take(m[2], m[0]);
  for (const m of text.matchAll(BUT_FOR)) if (OF_PLACES.test(text.slice(Math.max(0, m.index - 100), m.index).split(/[.;!?\n]/).at(-1)!)) take(m[2], m[0]);
  return countries.size ? { countries: [...countries], said } : null;
}

/** The places a run of words names. Words in lower case that happen to be a city or a state are nothing. */
function placesSaid(raw: string): Places {
  const cased = raw
    .replace(/\b(?:the )?(?:continental|contiguous|lower 48(?: states)?|mainland) (?=U)/gi, "")
    .replace(/\b(american|canadian|mexican|british|european|indian|australian|german|brazilian|irish|dutch|french|spanish|polish)\b/gi, (m) => DEMONYMS[m.toLowerCase()] ?? m)
    // only words with a capital can name a place in a sentence; "and", "or", commas keep a list together
    .split(/(\s+)/)
    .map((w) => (/^\s+$/.test(w) || /^(?:and|or|of|the|&|\/|,|-|–)$/i.test(w) || /^[("'“‘]*\p{Lu}/u.test(w) ? w : ","))
    .join("");
  return placesIn(cased);
}
const known = (p: Places): boolean => p.countries.length > 0;
/** What a pattern found, ending with a whole word. */
const quoted = (text: string, m: RegExpExecArray): string => {
  const at = m.index + m[0].length;
  const said = /\p{L}$/u.test(m[0]) && /^\p{L}/u.test(text.slice(at, at + 1)) ? m[0].replace(/\s+\S*$/, "") : m[0];
  return said.replace(/^(?:[a-z)•*·-]?\s)+(?=Based in)/, "");
};

/** "Remote | Americas, Europe, or Israel": the places right after the word, as far as they are places. */
function remoteList(text: string): { places: Places; said: string } | null {
  for (const m of text.matchAll(/\b(?:Remote|REMOTE)\s*(?:\||:|[–-])\s*([^\n|.;]{3,160})/gu)) {
    const items: string[] = [];
    for (const raw of m[1].split(/\s*(?:,|\/|&|\band\b|\bor\b)\s*/)) {
      if (!raw) continue;
      const name = placesIn(raw).named[0];
      if (!name || !raw.replace(/^the /i, "").toLowerCase().startsWith(name.replace(/^the /i, "").toLowerCase())) break;
      items.push(name);
      if (raw.replace(/^the /i, "").length > name.length + 2) break; // the last one, with the next sentence behind it
    }
    if (items.length > 1) return { places: placesIn(items.join(", ")), said: `Remote: ${items.join(", ")}` };
  }
  return null;
}
/** "We work with developers based in 75+ eligible countries across Europe, … selected countries in Asia (Japan, Singapore…)": of a region with a list in brackets, only the list. */
function eligibleList(text: string): { places: Places; said: string } | null {
  const m = /\b(?:work with|hire|hiring|engage|contract(?: with)?|accept|open to|looking for)\b[^.;:\n]{0,40}\b(?:developers|engineers|contractors|freelancers|people|candidates|talent|specialists|professionals)\b[^.;:\n]{0,20}\b(?:based|located|living|residing) in (?:(?:over |more than )?\d+\+? )?(?:(?:eligible|selected|approved|supported|the following) )*(?:countries|locations|regions)(?: (?:across|in|from|including))?:? ([^\n]{10,800})/i.exec(text);
  if (!m || denied(text.slice(Math.max(0, m.index - 80), m.index))) return null;
  const said = m[1].split(/(?<=[a-z)])\.\s+(?=[A-Z])/)[0];
  const flat = said.replace(/(?:(?:selected|certain|some|specific|a few) (?:countries|locations|parts) (?:in|of|across) )?[^,();]{2,70}\(([^()]{4,400})\)/g, " $1 ");
  // a long list, a stretch at a time: one that's cut short would leave countries out
  const read = (flat.match(/[^,;]+(?:[,;]|$)/g) ?? []).map((x) => placesIn(x));
  const places = { anywhere: false, countries: [...new Set(read.flatMap((p) => p.countries))], named: [...new Set(read.flatMap((p) => p.named))] };
  return known(places) ? { places, said: words(m[0].slice(0, 150)) } : null;
}

// ---------------------------------------------------------------- the parts of a listing that name its place

/** A board that isn't the company's own writes the job's place as "Headquarters: Remote - US". */
function headquartersLine(text: string): { said: string; places: Places; remote: boolean } | null {
  const m = /^\s*Headquarters?:\s*([\s\S]{2,140}?)(?=\s+(?:URL:|About\b|Who we\b|At [A-Z]|The\b|Our\b|We\b|This\b|Job\b|We're\b|[A-Z][\w.]+ (?:is|was|are|has|enables|builds|exists|only|initiates)\b)|\n|$)/u.exec(text);
  if (!m) return null;
  const said = words(m[1], 120);
  return { said, places: placesIn(said), remote: /\bremote\b/i.test(said) };
}

/** "Senior developer - Canada", "Engineer (Chicago)", "AI Engineer (Remote - Ukraine)": a part of the title that is nothing but a place. */
function titlePlace(title: string): Places | null {
  const parts = [...[...title.matchAll(/\(([^()]{2,40})\)/g)].map((m) => m[1]), ...title.replace(/\([^()]*\)/g, " ").split(/\s[-–—|·•]\s|\s[-–—]|[-–—]\s|[|·•]|,\s/).slice(1)];
  for (const raw of parts) {
    const part = raw.replace(/\b(?:remote(?:ly)?|only|based|hybrid|on-?site|copy|contract|freelance|part[- ]time|full[- ]time|anywhere in|in|the|m\/f\/d|eligible|location)\b/gi, " ").replace(/[^\p{L}\p{N}., '/&-]/gu, " ").replace(/\s+/g, " ").trim();
    if (!part || part.length > 40) continue;
    const names = part.split(/\s*(?:,|\/|&|\band\b|\bor\b)\s*/i).filter(Boolean);
    // two letters are a place only for these: "AI" is also Anguilla, "GO" and "CI" other things
    if (names.length && names.every((n) => (n.length > 3 || /^(?:US|USA|UK|UAE|EU|IND)$/.test(n)) && known(placesIn(n.replace(/^IND$/, "India"))) && placesIn(n.replace(/^IND$/, "India")).named.some((x) => x.toLowerCase().replace(/^the /, "") === n.toLowerCase().replace(/^the /, "") || /^IND$/.test(n)))) return placesIn(names.map((n) => n.replace(/^IND$/, "India")).join(", "));
  }
  return null;
}

/** "Location: Hungary, remote (must be based in Hungary)", on a line of its own in the post. */
function locationLine(text: string): string | null {
  const m = /(?:^|[\n.•|]\s*|\s)(?:Job |Work |Primary |Your )?Locations?\s?[:–-]\s?([^\n;|•]{2,110})/u.exec(text.slice(0, 5000).replace(/\*+/g, ""));
  return m ? words(m[1].split(/\s(?:Rate|Pay|Job Type|Duration|Type|Compensation|Salary|Schedule|Hours|Employment|Start Date|Timings?|Time ?zone|Workplace|Department|Role Type|Engagement|Overview|About|Position|Reports?)\b/)[0].split(/(?<=[a-z)])\.\s/)[0], 110) : null;
}

const WORLD =
  /\b(?:(?:work|working|join|apply|remote(?:ly)?|live|hired?|hiring|based|located|candidates|open|available|role|position|job|location|contractors?)\b[^.;\n]{0,40}\b(?:anywhere in the world|anywhere on earth|any country(?! (?:in|where)))|(?:hire|hiring|recruit\w*|candidates|applicants|applications|teachers|developers|engineers|freelancers|contractors) (?:\w+ ){0,3}?from all (?:over|around) the world|(?:hire|hiring|recruit\w*) (?:\w+ ){0,3}?(?:globally|worldwide|from anywhere|in any country)|(?:open|available) (?:to (?:\w+ ){1,3})?(?:worldwide|globally|world[- ]wide)|work(?:ing)? (?:remotely )?from anywhere(?! (?:in|within|inside|across|on|you|for|up to|program|polic|week|day|month|\d))|(?:fully |100% |completely )?remote ?[-–(,/|]{1,2} ?(?:open )?(?:worldwide|globally|global|anywhere|world ?wide)(?! (?:in|within|team|leader|compan|customers|brand)\b)|remote (?:worldwide|anywhere)(?! (?:in|within)\b)|(?:worldwide|global(?:ly)?|anywhere) ?[-–(,/|]{1,2} ?(?:fully |100% )?remote\b|location (?:does(?:n(?:'|’)t| not) matter|is not important)|(?:any|all) countr(?:y|ies) (?:is |are )?(?:welcome|accepted|fine|ok)|where you (?:live|are) does(?:n(?:'|’)t| not) matter|remote[- ]anywhere)\b/iu;
/** A perk ("four weeks of work from anywhere") or a denial, not where the job may be done. */
const NOT_WORLD = new RegExp(`\\b(?:${NO}|no longer|including|includes|weeks?|days?|months?|perks?|option(?:al)? (?:to )?|arrangements,?)\\b[^.;\\n]{0,40}$`, "i");
/** "Our customers are located anywhere in the world": said of somebody else than who does the work. */
const OTHERS = /\b(?:customers?|clients?|users?|offices?|partners?|brands?|stores?|shops?|merchants?|players?|students?|patients?|guests?|investors?|suppliers?|subscribers?|readers?|viewers?|audiences?|businesses|families|travell?ers?)\b[^.;!?\n]{0,60}$/i;
function worldIn(text: string): string | null {
  for (const m of text.matchAll(new RegExp(WORLD, "giu"))) {
    const before = text.slice(Math.max(0, m.index - 80), m.index);
    if (NOT_WORLD.test(plainly(before.slice(-45))) || refuses(m[0].replace(/\bdoes(?:n(?:'|’)t| not) matter\b|\bis not important\b/gi, " "))) continue;
    if (/^(?:based|located|live|available|open)\b/i.test(m[0]) && OTHERS.test(before)) continue;
    return m[0];
  }
  return null;
}

// ---------------------------------------------------------------- the listing's own location

/** "EU time zones", "2h CET overlap": when you'd work, not where you'd be. */
const HOURS = /[^()|;,/]*\b(?:time ?-?zones?|overlap|TZ|CEST?|GMT|UTC|EST|PST|business hours|working hours)\b[^()|;,/]*/giu;
const cityOnly = (p: Places): boolean => p.named.length > 0 && p.named.every((n) => !isCountryOrRegion(n));
function isCountryOrRegion(n: string): boolean {
  const v = n.toLowerCase().replace(/^the /, "").replace(/\.$/, "");
  if (/^(?:us|usa|u\.s|u\.s\.a|uk|u\.k|uae|eu|eea|nl)$/.test(v)) return true;
  const p = placesIn(n);
  return p.countries.length > 1 || p.countries.some((c) => countryName(c).toLowerCase() === v) || /^(?:england|scotland|wales|holland|america|korea|czech republic|t[uü]rkiye|deutschland)$/.test(v);
}

interface At {
  /** where it may be done from; no countries: it doesn't say */
  places: Places;
  /** it names only a town, beside "remote": the office's, most likely */
  town: string;
  townIn: Country[];
  /** some of it can be done from home */
  remote: boolean;
}
/** "NYC or remote", "Remote (US) | Berlin", "Athens, Greece / REMOTE": what the remote part is open to is said beside it. */
function readLocation(location: string, isRemote: boolean): At {
  // "Remote - Anywhere, USA": anywhere in that country, not in the world
  const line = location.replace(HOURS, " ").replace(/\banywhere\b[\s,–-]+(?=(?:in )?(?:the )?([^|;•·/()]{2,60}))/giu, (m, after: string) => (/^(?:or|and|worldwide|global\w*|the world)\b/i.test(after) || !placesIn(after).countries.length ? m : ""));
  const all = placesIn(line);
  const remoteHere = /\bremote\b/i.test(location) && !/\b(?:no|not) (?:\w+ )?remote\b|\bpotentially remote\b|\bsome remote\b/i.test(location);
  if (!remoteHere && !isRemote) return { places: all, town: "", townIn: [], remote: false };
  const none: Places = { anywhere: false, countries: [], named: [] };
  if (remoteHere) {
    // what stands in brackets belongs together: "Remote (US or anywhere)"
    const parts = line
      .replace(/\([^()]*\)/g, (m) => m.replace(/\bor\b/gi, ",").replace(/\s\/\s/g, ",").replace(/[|;•·]/g, ","))
      .split(/\s*(?:[|;•·]|\s\/\s|\bor\b|\band\b(?=[^()]*\bremote\b))\s*/iu)
      .filter((x) => /\bremote\b/i.test(x));
    const said = parts.map((x) => placesIn(x));
    const found = said.filter((p) => known(p) || p.anywhere);
    if (found.length) {
      const places = { anywhere: found.some((p) => p.anywhere), countries: [...new Set(found.flatMap((p) => p.countries))], named: [...new Set(found.flatMap((p) => p.named))] };
      if (places.anywhere || !cityOnly(places)) return { places, town: "", townIn: [], remote: true };
      return { places: none, town: places.named.join(", "), townIn: places.countries, remote: true };
    }
    // "Remote | Full-time | Germany": a country standing by itself still says where
    const alone = line.split(/\s*[|;•·]\s*/u).filter((x) => !/\bremote\b/i.test(x)).map((x) => placesIn(x)).filter((p) => known(p) && !cityOnly(p) && p.named.every(isCountryOrRegion));
    if (alone.length) return { places: { anywhere: false, countries: [...new Set(alone.flatMap((p) => p.countries))], named: alone.flatMap((p) => p.named) }, town: "", townIn: [], remote: true };
    return { places: all.anywhere ? all : none, town: all.named.join(", "), townIn: all.countries, remote: true };
  }
  return cityOnly(all) && !all.anywhere ? { places: none, town: all.named.join(", "), townIn: all.countries, remote: true } : { places: all, town: "", townIn: [], remote: true };
}

// ---------------------------------------------------------------- a visa, a right to work

/** "Onsite preferred, REMOTE considered for exceptional candidates". */
const HOME_TOO = /\b(?:remote (?:is )?(?:considered|possible|negotiable|an option|ok(?:ay)?|available|for (?:exceptional|the right|strong|senior))|(?:open to|consider(?:ing)?|willing to consider) (?:fully )?remote|or (?:fully )?remote(?: for)?)\b[^.|\n]{0,60}/i;

const VISA_NO =
  /\b(?:no (?:visa|h-?1b|work permit)(?:\w| )* ?(?:sponsor\w*|support|assistance|transfer)?|no sponsorship|(?:do(?:es)? not|don(?:'|’)t|cannot|can(?:'|’)t|can not|unable to|not able to|won(?:'|’)t|will not|are not|is not|not currently|not in a position to)(?: \w+){0,5} (?:sponsor\w*|provide (?:any )?(?:visa|immigration|relocation)|offer (?:any )?(?:visa|sponsorship|relocation)|visa)|without (?:the need for )?(?:\w+ ){0,3}sponsorship|sponsorship (?:is |will )?(?:not|un)\s?(?:be )?(?:available|offered|provided|possible)|not eligible for (?:visa )?(?:sponsorship|relocation)|visa (?:sponsorship|support|assistance) (?:is |will be )?(?:not|un)\s?\w+|must (?:already )?(?:have|hold|possess) (?:a |an )?(?:valid |the |existing |legal )*(?:right to work|work (?:permit|authori[sz]ation|visa)|visa|settlement status))\b/iu;
const VISA_YES =
  /\b(?:visa (?:and relocation )?(?:sponsorship|support|assistance|help|sponsoring)(?: is| are)?(?: \w+){0,2} (?:available|provided|offered|possible|included|considered)|(?:we|will|can|happy to|able to|do) (?:\w+ ){0,3}?sponsor\w*(?: \w+){0,4} (?:visas?|work permits?|h-?1b|permit)|(?:we|will|can|happy to|able to|do)(?: \w+){0,2} (?:offer|provide|support|cover|help with|assist with)(?: \w+){0,5} (?:visa|work permit)|visa ?(?:\+|&|and|\/) ?relocation|relocation ?(?:\+|&|and|\/) ?visa|sponsor your (?:\w+ )?visa|visa, ?flights?|visa (?:provided|included|sponsored)|h-?1b (?:transfers? )?(?:ok|welcome|considered|sponsorship available)|will sponsor|visa sponsorship(?=\s*(?:[,.;|)\n]|$)))\b/iu;
const MOVING = /\b(?:relocation (?:assistance|support|package|help|bonus|allowance|budget|provided|included|offered|available)(?! (?:is |are |will )?(?:not|un|cannot|(?:ca|wo|is|are)n(?:'|’)t))|we(?:'|’)ll relocate|help (?:you )?(?:with )?(?:relocat\w+|moving to)|paid relocation|(?:visa|relocation) ?(?:\+|&|and|\/) ?(?:relocation|visa))\b/iu;
/** Said in the same breath; a new sentence or the next point of a list is another matter. */
const NEGATED = new RegExp(`\\b(?:no|without|unfortunately|${NO})\\b(?:(?!\\s[-–•*]\\s)[^.;!?\\n])*$`, "i");
/** "Visa sponsorship cannot be provided", "applicants who need sponsorship won't be considered", "Visa sponsorship: no". */
const VISA_REFUSED = new RegExp(`\\b(?:visas?|sponsorship|work permits?)(?: sponsorship| support| assistance| help)?\\s*[:–-]\\s*(?:no|none|n/a|not \\w+)\\s*(?:$|[\\n.;,|)])|\\b(?:visas?|sponsorship|work permits?)\\b(?:(?!\\b(?:but|and|while|though|details?|info(?:rmation)?)\\b)[^.;,\\n]){0,50}?\\b${NO} (?:be )?(?:\\w+ )?(?:considered|accepted|provided|offered|available|possible|supported|sponsored|given|eligible)\\b`, "i");
/** "Is visa support available? No." */
const SAYS_NO_AFTER = new RegExp(`^\\s*(?:[:?]\\s*(?:no|none|n/a|not)\\b|(?:is |are |will )?${NO}\\b|unavailable\\b)`, "i");
/** A posting's first line says it in one word: "| VISA |". */
const VISA_HEAD = /(?:^|[|·•(])\s*(?:VISA|Visa)(?:\s*(?:\+|&|and|\/)\s*\w+)?\s*(?=[|·•)]|$)/u;

/** Does it help with a visa? The words that say so, or that it doesn't. A card network called Visa says nothing. */
export function visaIn(text: string, location = ""): { help: "yes" | "no"; said: string } | null {
  const t = text.slice(0, 7000);
  const no = VISA_NO.exec(t) ?? VISA_REFUSED.exec(t);
  const head = VISA_HEAD.exec(`${location}\n${t.slice(0, 300).split("\n")[0]}`);
  if (head && !/\bno\b/i.test(head[0])) return { help: "yes", said: words(head[0].replace(/[|·•()]/g, " ")) };
  let refused = no ? words(no[0]) : "";
  for (const yes of all(VISA_YES, t)) {
    const end = yes.index + yes[0].length;
    // "Relocation: not eligible for relocation assistance": the words that say no hold the ones that say yes
    if (no && no.index <= end && yes.index <= no.index + no[0].length + 40) continue;
    const before = t.slice(Math.max(0, yes.index - 45), yes.index);
    if (refuses(yes[0]) || denied(before) || SAYS_NO_AFTER.test(t.slice(end, end + 30))) refused ||= around(t, yes.index, yes[0].length);
    else if (!NEGATED.test(plainly(before))) return { help: "yes", said: words(yes[0]) };
  }
  return refused ? { help: "no", said: refused } : null;
}

/** Does it help with moving? */
export function movingIn(text: string): string | null {
  const m = MOVING.exec(text.slice(0, 7000));
  return m && !NEGATED.test(text.slice(Math.max(0, m.index - 45), m.index)) ? words(m[0]) : null;
}

/** The same for a job's own line; null when it says nothing of either. */
export function visaLabel(text: string, location = ""): string | null {
  const v = visaIn(text, location)?.help;
  return v === "yes" ? "Visa help offered" : v === "no" ? "No visa sponsorship" : movingIn(`${location}\n${text}`) ? "Relocation help offered" : null;
}

const CITIZENS =
  /\b(?:(?:must be|only|be) (?:a |an )?(?:U\.?S\.?|United States|American|UK|British|EU|Canadian|Australian|Indian) (?:citizens?|persons?|nationals?)|(?:U\.?S\.?|United States) (?:citizenship|citizens?(?: only| required))|citizenship (?:is )?(?:required|requirement)|(?:hire|consider|employ) (?:only )?(?:U\.?S\.?|United States) (?:citizens|persons)|only hire (?:U\.?S\.?|United States)|(?:active |current )?(?:TS\/SCI|top[- ]secret|secret clearance|security clearance)(?: \w+){0,3}(?: required| clearance)?|public trust(?: \w+)? (?:clearance|required|requirements?|position)|export control(?:led)?(?: regulations| laws))\b/iu;
const NOT_NEEDED = /\b(?:no|not|without|isn(?:'|’)t|if|security clearance: no|clearance: no)\b[^.;\n]{0,25}$/i;
/** "U.S. work authorization required", "authorized to work in the US", in either order. */
const AUTHORIZED = new RegExp(`\\b(?:authori[sz]ed to work|(?:right|permission|eligib\\w+|entitled) to work|work (?:authori[sz]ation|permit|visa))(?: (?:lawfully|legally|full[- ]time))? (?:in|for|within) ${TAIL}|(?<![A-Za-z])${P} [Ww]ork [Aa]uthori[sz]ation\\b`, "u");
const EACH_COUNTRY = /\b(?:the country|their country|your country|country (?:where|in which|of residence)|local(?:ly)?|where (?:you|they|the role))\b/i;

// ---------------------------------------------------------------- how it takes people abroad

const EOR_NAMES = "Deel|Remote\\.com|Oyster(?:HR| HR)?|Papaya Global|Multiplier|Velocity Global|Globali[sz]ation Partners|G-P|Omnipresent|Rippling|Atlas HXM|Skuad|Rivermate|Lano|Pebl";
const EOR = new RegExp(`\\b(?:[Ee]mployers?[- ][Oo]f[- ][Rr]ecord|EMPLOYER OF RECORD|EOR)\\b|\\b(?:employ\\w*|hir\\w+|engag\\w+|contract\\w*|payroll|paid|onboard\\w*)\\b[^.;\\n]{0,50}\\b(?:through|via|using|with|by|on) (?:our (?:partner|provider),? )?(?:${EOR_NAMES})\\b`, "u");
const ABROAD: [Tag, RegExp][] = [
  ["agency", /\b(?:(?:looking for|seeking|need|want|hire|hiring|partner with|open to|welcome) (?:\w+ ){0,5}?(?:agenc(?:y|ies)|dev(?:elopment)? shops?|studios?|(?:offshore|overseas|external|outsourced) (?:\w+ ){0,2}(?:teams?|partners?|compan(?:y|ies))|development partners?)|agencies (?:welcome|ok|are welcome|may apply|considered)|white[- ]label|sub-?contract\w*)\b/i],
  ["contractor", /\b(?:(?:international|global|overseas|foreign|offshore|worldwide|non-?US) (?:\w+ )?contractors?|contractors? (?:\w+ ){0,3}?(?:worldwide|globally|outside (?:of )?the U\.?S\.?|abroad|from any(?:where| country)|in other countries)|(?:outside|non) (?:of )?(?:the )?U\.?S\.? [^.;\n]{0,70}\bcontractors?|independent contractor (?:agreement|arrangement|basis|engagement)|b2b (?:contract|basis|agreement|cooperation))\b/i],
  ["employee", /\b(?:we (?:hire|employ|have (?:employees|team ?mates|people|teammates)) (?:\w+ ){0,3}?(?:in|across|from) (?:over |more than )?\d+\+? countries|hires? (?:new )?team ?members? in countries around the world|team (?:members )?(?:is |are )?(?:spread|distributed|working) (?:\w+ ){0,3}?(?:across|over|in) (?:over |more than )?\d+\+? countries|team members across \d+\+? countries|employees in \d+\+? countries|globally distributed team|fully distributed (?:team|company)|distributed (?:team|company) (?:across|around|over))\b/i],
];
const REGION: [Tag, RegExp][] = [
  ["apac", /\b(?:APAC|Asia[- ]Pacific|Asia)\b/],
  ["europe", /\b(?:Europe(?:an Union)?|EMEA|EU|EEA)\b/],
];

// ---------------------------------------------------------------- all of it, for one listing

export function openOf(p: OpenPost): OpenTo {
  const text = p.text ?? "";
  const column = p.remote ?? "";
  const hq = headquartersLine(text);
  const line = locationLine(text);
  const bare = !p.location.trim() || /^(?:remote(?: \/ remote)?|anywhere(?: in the world)?|worldwide|global|home ?office|remote job|flexible|multiple locations|remote · \d+ \w+)$/i.test(p.location.trim());
  const said: OpenTo["said"] = {};
  const tags = new Set<Tag>();
  const tag = (t: Tag, quote: string) => {
    tags.add(t);
    said[t] ??= words(quote);
  };

  // ---- where the work is done
  let mode = modeOf([p.location, column].filter(Boolean).join(" · "), `${p.title}\n${text}`);
  if (/\bremote\b/i.test(column) && !/\bonsite\b/i.test(column)) mode = "remote";
  else if (!mode && line) mode = modeOf(line, "");
  if (mode === "remote" && bare && line && /\bhybrid\b/i.test(line) && !/\bremote\b/i.test(line)) mode = "hybrid";
  if (mode === "remote" && /\b(?:some|partly|occasional(?:ly)?|limited|mostly in[- ]person)\b[^|;]{0,20}\bremote\b/i.test(p.location)) mode = "hybrid";
  const at = readLocation(p.location, mode === "remote");
  if (at.remote) mode = "remote"; // "hybrid or remote": from home is possible
  // its board ticked "remote", it names a town, and the text says the role is at the office there
  const seat = mode === "remote" && at.town && !/\bremote\b/i.test(p.location) ? ROLE_AT_OFFICE.exec(text) : null;
  if (seat) (mode = /hybrid/i.test(seat[0]) ? "hybrid" : "onsite"), (at.places = { anywhere: false, countries: at.townIn, named: [at.town] }), (at.town = "");

  const mostly = mode === "onsite" || mode === "hybrid" ? HOME_TOO.exec(`${p.location}\n${text.slice(0, 1500)}`) : null;
  const homeToo = mostly && !NEGATED.test(text.slice(0, 1500).slice(0, Math.max(0, mostly.index - p.location.length - 1)).slice(-40)) ? words(mostly[0], 90) : "";

  // ---- the places you must be in, the plainest words first
  type Limit = { places: Places; said: string; sure: number };
  const limits: Limit[] = [];
  const limit = (places: Places | null, quote: string, sure: number) => places && known(places) && limits.push({ places, said: words(quote), sure });
  const head = `${p.title}\n${p.location}\n${text}`.slice(0, 9000);
  const own = at.places;
  // where its source names countries, a sentence counts only when it narrows them: others are notices
  // for some applicants ("If you live in California…") or about the company
  const listed = [...(p.places ?? []), ...(OPEN_LINE.exec(text)?.[1].split(/,\s*/) ?? []), ...(/countries incl\. ([\w ]+)\)/.exec(column)?.slice(1) ?? [])].map((x) => x.trim()).filter(Boolean);
  if (listed.length) {
    const all = placesIn(listed.join("; "));
    own.countries = [...new Set([...own.countries, ...all.countries])];
    if (!own.named.length) own.named = listed;
  }
  const given = known(own) && !own.anywhere;
  let doubt: OpenTo["doubt"] = null;
  /** the countries its location names one by one, not as part of a region */
  const byName = new Set(own.named.flatMap((n) => { const { countries } = placesIn(n); return countries.length === 1 ? countries : []; }));
  const sentence = (places: Places, quote: string, must: boolean, general = false) => {
    if (!given) return void limit(places, quote, 3);
    // a general list of where an employer hires doesn't take back a country this very listing names
    const both = own.countries.filter((c) => places.countries.includes(c) || (general && byName.has(c)));
    const named = general ? both.filter((c) => !places.countries.includes(c)) : [];
    if (named.length) doubt = { in: named, say: "the countries it says it hires in leave it out" };
    if (must && both.length && both.length < own.countries.length) limit({ ...places, countries: both }, quote, 3);
    // "Remote, Asia" above and "you must be based in Canada" below
    if (must && !general && !both.length && known(places)) doubt ??= { in: own.countries, say: `the text says “${words(quote, 90)}”` };
  };
  for (const [i, re] of LIMITS.entries()) {
    const m = holds(re, head);
    if (m) sentence(placesSaid(m[1]), quoted(head, m), i === 0 || i === LIMITS.length - 2);
  }
  const oneOf = BASED_IN_ONE.exec(text.slice(0, 9000));
  if (oneOf) sentence(placesSaid(oneOf[1]), quoted(text, oneOf), true);
  for (const l of [remoteList(text.slice(0, 1500)), eligibleList(text.slice(0, 9000))]) if (l) sentence(l.places, l.said, true, true);
  if (!given && (mode === "onsite" || mode === "hybrid"))
    for (const re of AT_OFFICE) {
      const m = re.exec(text.slice(0, 9000));
      if (m && known(placesSaid(m[1]))) limit(placesSaid(m[1]), quoted(text, m), 3);
      if (limits.length) break;
    }
  // its location, and the line with the headquarters, were read on their own
  const seated = given ? ROLE_BASED.exec(text.slice(0, 9000)) : null;
  const seatIn = seated ? placesSaid(seated[1]) : null;
  if (seatIn && known(seatIn) && !seatIn.countries.some((c) => own.countries.includes(c))) doubt = { in: own.countries, say: `the text says the role is in ${seatIn.named[0]}` };
  const said1 = `${p.title}\n${hq ? text.replace(/^\s*Headquarters?:[^\n]*/, (l) => l.slice(l.indexOf(hq.said.slice(0, 12)) + hq.said.length)) : text}`.slice(0, 9000);
  for (const re of SHORT) {
    const m = holds(re, said1);
    if (m) sentence(placesIn(m[1]), m[0], true);
  }
  const people = holds(ONLY_PEOPLE, head);
  if (people) sentence(placesSaid(people[1]), people[0], true);
  if (given) limit(own, listed.length > 6 ? `Open to ${listed.length} countries: ${listed.slice(0, 5).join(", ")}…` : p.location || listed.join(", "), 2);
  // "Remote (US)" in the job search's own column, and no place anywhere else in the listing
  if (!p.location.trim() && /^remote \((?!worldwide|\d)/i.test(column)) limit(placesIn(/\(([^)]+)\)/.exec(column)?.[1] ?? ""), column, 1);
  if (bare || own.anywhere) {
    if (hq?.remote) limit(hq.places, `Headquarters: ${hq.said}`, 2);
    limit(titlePlace(p.title), p.title, 2);
    if (line) limit(placesIn(line), `Location: ${line}`, 2);
  }

  // ---- open to anyone
  const role = WORLD_ROLE.exec(text.slice(0, 9000));
  const world = role ? words(role[0]) : given || (at.town && /\b(?:hire|hiring|recruit\w*)\b/i.test(worldIn(text) ?? "")) ? null : worldIn(`${p.title}\n${p.location}\n${text}`.slice(0, 7000));
  const label = own.anywhere;
  const strongest = Math.max(0, ...limits.map((l) => l.sure));
  const lineAnywhere = Boolean(line && placesIn(line).anywhere && !known(placesIn(line)));
  // the post's own "anywhere in the world" beats a list of places; "must be based in…" beats that
  // "Headquarters: Remote, Canada" above, "Remote-Global" below: two answers, so it's asked and not guessed
  const both = Boolean(world && !role && hq?.remote && known(hq.places) && strongest === 2 && /^(?:fully )?remote/i.test(world));
  if (both) (at.town = hq!.places.named.join(", ")), (at.townIn = hq!.places.countries);
  const anywhere = both ? false : (Boolean(world) || (lineAnywhere && !given)) && strongest < 3 ? true : label && !limits.length;
  const picked = anywhere || both ? [] : limits.filter((l) => l.sure === strongest);
  // two sentences that name places: a role in several countries is open to all of them
  const left = leftOutIn(head);
  // the country its own location names: two answers, so it's asked and not guessed
  const torn = left ? left.countries.filter((c) => byName.has(c)) : [];
  if (torn.length) doubt = { in: torn, say: "the text says it can't take people there" };
  const except = left ? left.countries.filter((c) => !byName.has(c)) : [];
  if (except.length) said.except = left!.said;
  const only = [...new Set(picked.flatMap((l) => l.places.countries))].filter((c) => !except.includes(c));
  const names = [...new Set(picked.flatMap((l) => l.places.named).map((n) => (/^[A-Z]{2}$/.test(n) && !/^(?:US|UK|EU|NL)$/.test(n) ? countryName(placesIn(`Town, ${n}`).countries[0] ?? n) : n)))];
  const onlySaid = names.length > 8 ? `${names.length} countries` : words(names.join(", "), 90);
  const why = picked[0]?.said ?? "";

  if (anywhere && mode === null) mode = "remote"; // open to people anywhere: it isn't at an office

  // ---- a right to work, a passport, a clearance
  const c = CITIZENS.exec(head);
  const citizens = Boolean(c && !NOT_NEEDED.test(head.slice(Math.max(0, c.index - 40), c.index)) && asked(head, c.index, c[0].length));
  const right = AUTHORIZED.exec(head);
  const a = right && asked(head, right.index, right[0].length) ? right : null;
  const askedIn = a && !EACH_COUNTRY.test(a[1] ?? "") ? (a[2] ? placesIn(a[2]) : placesSaid(a[1] ?? "")) : null;
  const other = permitIn(`${p.title}\n${text}`);
  const permit = citizens ? words(c![0]) : askedIn && known(askedIn) ? words(a![0]) : (other?.said ?? null);
  const permitAt = citizens ? (placesIn(c![0].replace(/\bUnited States|American\b/i, "US")).countries.length ? placesIn(c![0].replace(/\bUnited States|American\b/i, "US")).countries : /ts\/sci|secret|public trust|export/i.test(c![0]) ? ["US"] : (other?.in ?? [])) : askedIn && known(askedIn) ? askedIn.countries : (other?.in ?? []);

  const v = visaIn(text, p.location);
  const moving = movingIn(`${p.location}\n${text}`);
  const zone = zoneIn(`${p.location}\n${text}`);
  const who = whoIn(`${p.title}\n${text}`);

  // ---- what kind of open it is, each with its words
  if (anywhere) tag("worldwide", world ?? (lineAnywhere ? `Location: ${line}` : p.location || column));
  else if (only.length && mode === "remote") tag("countries", why);
  else if (only.length) tag("restricted", why);
  if (!anywhere && picked.length) for (const [t, re] of REGION) if (picked.some((l) => l.places.named.some((n) => re.test(n)))) tag(t, why);
  if (only.length && strongest === 3) tag("residents", why);
  if (citizens) tag("citizens", permit!);
  else if (permit && permitAt.length) tag("permit", permit);
  if (v?.help === "yes") tag("visa", v.said);
  else if (v) said.novisa = v.said;
  const e = EOR.exec(text);
  if (e) tag("eor", around(text, e.index, e[0].length));
  for (const [t, re] of ABROAD) {
    const m = re.exec(text);
    if (m && !(t === "agency" && who === "individuals")) tag(t, m[0]);
  }
  if (/\bfreelanc/i.test(p.employment ?? "") && anywhere) tag("freelancer", p.employment!);
  if ((mode === "onsite" || mode === "hybrid") && only.length) tag("relocation", moving ?? (why || p.location));
  if (!anywhere && !only.length && !(permit && permitAt.length)) tag("unknown", mode === "remote" ? "Remote" : "");
  if (!said.unknown) delete said.unknown;

  return { mode, anywhere, only, onlySaid, except, town: anywhere || only.length ? "" : words(at.town, 60), townIn: anywhere || only.length ? [] : at.townIn, doubt: anywhere ? null : doubt, homeToo, permit, permitIn: permitAt, citizens, visa: v?.help ?? null, moving: Boolean(moving), zone: zone && { from: zone.from, to: zone.to, overlap: zone.overlap, name: zone.name }, who, tags: [...tags], said };
}

// ---------------------------------------------------------------- …and for one person

export interface Where {
  /** where you live and work from */
  home: Country[];
  /** where you may take a job without a new visa, besides home */
  allowed: Country[];
  /** no: you stay where you are. sponsored: you'd move when they help with the visa. ask: also when a post doesn't mention one */
  relocate: "no" | "sponsored" | "ask";
  /** your hours from UTC */
  offset: number | null;
}

export interface Openness {
  can: "yes" | "no" | "check";
  /** why not, or what to check */
  why: string[];
  /** what speaks for it, with the post's words */
  good: string[];
  /** how well the place suits, 0 to 1 */
  part: number;
  /** what kind of reason that is (lib/relevance/judge.ts, REASONS) */
  code: "place" | "permit" | "unsaid";
}

const list = (xs: Country[]): string => (xs.length > 3 ? `${xs.slice(0, 3).map(countryName).join(", ")} and ${xs.length - 3} more` : xs.map(countryName).join(" or "));

/** How a listing is open to somebody, in one word, for counts: it says so for everybody, for their country, at an office there, with a move; it doesn't say; or it isn't. */
export const ACCESS = {
  world: "Open to people anywhere",
  country: "Open to your country by name",
  office: "At an office in your country",
  move: "Abroad, with a move",
  unsaid: "Doesn't say who may apply",
  no: "Not open to you",
} as const;
export type Access = keyof typeof ACCESS;
export const isAccess = (x: unknown): x is Access => typeof x === "string" && Object.hasOwn(ACCESS, x);
export function accessOf(o: OpenTo, op: Openness, me: Where): Access {
  if (op.can === "no") return "no";
  const mine = o.only.some((c) => me.home.includes(c) || me.allowed.includes(c));
  if (op.can === "check" && op.code !== "permit" && !mine) return o.only.length ? "move" : "unsaid";
  if (o.anywhere) return "world";
  if (mine) return o.mode === "onsite" || o.mode === "hybrid" ? "office" : "country";
  return o.only.length ? "move" : "unsaid";
}
/** The one country a listing or its company belongs to, for counts by country: the company's, else the only one it names; "" when neither is known. */
export const homeOf = (hq: Country[], o: Pick<OpenTo, "only">): string => (hq.length === 1 ? hq[0] : !hq.length && o.only.length === 1 ? o.only[0] : "");

/** May this person take it? "No" only when the post says so; what it leaves open is for them to check. */
export function openFor(o: OpenTo, me: Where): Openness {
  const got = byPlace(o, me);
  const r: Openness = { ...got, code: got.code ?? (got.can === "check" ? "unsaid" : "place") };
  const mine = [...me.home, ...me.allowed];
  // it says it can't take people from where you live
  if (r.can !== "no" && me.home.length && me.home.every((c) => o.except.includes(c))) {
    const why = `It says it can't take people in ${list(me.home)} (“${o.said.except}”).`;
    return me.allowed.some((c) => !o.except.includes(c)) ? { can: "check", why: [why], good: [], part: 0.2, code: "place" } : { can: "no", why: [why], good: [], part: 0, code: "place" };
  }
  if (r.can === "yes" && o.doubt?.in.some((c) => mine.includes(c)) && !o.only.some((c) => mine.includes(c) && !o.doubt!.in.includes(c)))
    return { can: "check", why: [`It's listed for ${countryName(o.doubt.in.find((c) => mine.includes(c))!)}, but ${o.doubt.say}: ask before you apply.`], good: [], part: 0.3, code: "unsaid" };
  // open where you are, and it asks for a clearance without saying whose
  if (r.can === "yes" && o.permit && !o.permitIn.length && /clear|nv1|trust|secret|baseline/i.test(o.permit)) return { can: "check", why: [`It asks for a clearance (“${o.permit}”).`], good: r.good, part: 0.3, code: "permit" };
  return r;
}
function byPlace(o: OpenTo, me: Where): Omit<Openness, "code"> & { code?: Openness["code"] } {
  const mine = [...new Set([...me.home, ...me.allowed])];
  const out = (why: string, code: Openness["code"] = "place") => ({ can: "no" as const, why: [why], good: [], part: 0, code });
  if (!mine.length) return { can: "yes", why: [], good: [], part: 0.5 }; // you haven't said where you are
  const where = o.onlySaid || list(o.only);
  const there = o.only.some((c) => mine.includes(c));
  const open = openTo(mine, { anywhere: o.anywhere, countries: o.only, named: [] });
  const move = me.relocate !== "no" && o.visa === "yes" && !o.citizens;

  // a passport or a right to work somewhere you don't have it, unless the role is open where you are
  const barred = o.permitIn.length > 0 && !o.permitIn.some((c) => mine.includes(c));
  if (o.citizens && barred) return out(`It asks for citizenship or a clearance (“${o.permit}”).`, "permit");
  if (barred && !there && !move && !(o.anywhere && o.mode === "remote")) return out(`It asks for the right to work there (“${o.permit}”).`, "permit");

  if (o.mode === "onsite" || o.mode === "hybrid") {
    const kind = o.mode === "hybrid" ? "Partly at an office" : "On site";
    if (there) return { can: "yes", why: [], good: [`${kind.toLowerCase()} in ${list(o.only.filter((c) => mine.includes(c)))}`], part: 0.9 };
    if (move) return { can: "yes", why: [], good: [`${kind.toLowerCase()} in ${where || "another country"}, with visa help (“${o.said.visa}”)`], part: 0.75 };
    if (o.moving && me.relocate !== "no" && o.visa !== "no" && o.only.length) return { can: "check", why: [`${kind} in ${where}. They help with moving; nothing is said about a visa.`], good: [], part: 0.35 };
    if (!o.only.length) return { can: "check", why: [`${kind}, and the post doesn't say where.`], good: [], part: 0.3 };
    if (o.homeToo && !barred) return { can: "check", why: [`${kind} in ${where}, but it says “${o.homeToo}”: ask whether that's open to people elsewhere.`], good: [], part: 0.3 };
    if (me.relocate === "ask" && o.visa !== "no") return { can: "check", why: [`${kind} in ${where}, and nothing is said about a visa.`], good: [], part: 0.3 };
    return out(`${kind} in ${where}${me.relocate === "no" ? "" : o.visa === "no" ? ", without visa help" : ", and no visa help is mentioned"}.`);
  }
  if (o.anywhere) return { can: "yes", why: [], good: [`open to people anywhere (“${o.said.worldwide}”)`], part: 1 };
  if (open === "yes") return { can: "yes", why: [], good: [`open to people in ${list(o.only.filter((c) => mine.includes(c)).slice(0, 2))}`], part: 1 };
  if (move && o.only.length) return { can: "yes", why: [], good: [`in ${where}, with visa help (“${o.said.visa}”)`], part: 0.75 };
  if (open === "no") return out(`Only open to people in ${where}.`);
  if (o.townIn.some((c) => mine.includes(c))) return { can: "yes", why: [], good: [`remote, and it names ${o.town}`], part: 0.9 };
  if (o.permitIn.some((c) => mine.includes(c))) return { can: "yes", why: [], good: [`you have the right to work it asks for (“${o.permit}”)`], part: 0.9 };
  // hours are asked for and nobody could keep them from home: worth knowing before you write
  const far = o.zone && me.offset !== null ? hoursApart(me.offset, o.zone) : null;
  return { can: "check", why: [...(o.permit && !o.permitIn.length ? [`It says “${o.permit}”.`] : []), o.mode === "remote" ? `Remote, and ${o.town ? `it names only ${o.town}: ask whether you may work from ${me.home.length === 1 ? countryName(me.home[0]) : "where you are"}` : "the post doesn't say where you may be"}${far !== null && far > 5 ? ` (it works ${o.zone!.name}, ${Math.round(far)} hours from yours)` : ""}.` : "The post doesn't say whether it's remote."], good: [], part: 0.35 };
}
