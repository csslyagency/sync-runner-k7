/**
 * Countries, regions, cities and time zones the way job posts write them, enough to answer "may
 * someone who works from X take this?" and "how far apart are the working days?". Rules only: no
 * lookups, nothing leaves the server, and "it doesn't say" is an answer of its own.
 */

/** ISO 3166 two-letter code, upper case. */
export type Country = string;

const list = (s: string) => s.split(" ");
const EU = list("AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE");
const EUROPE = [...EU, ...list("GB CH NO IS LI UA MD RS BA ME MK AL XK AD MC SM BY")];
const NORTH_AMERICA = list("US CA MX");
const CENTRAL_AMERICA = list("GT HN SV NI CR PA BZ");
const CARIBBEAN = list("DO CU HT JM TT BS BB PR");
const SOUTH_AMERICA = list("BR AR CL CO PE EC UY PY BO VE GY SR");
const GULF = list("AE SA QA KW BH OM");
const MIDDLE_EAST = [...GULF, ...list("IL JO LB IQ TR YE PS SY IR")];
const AFRICA = list("ZA NG KE EG MA GH TN DZ ET UG TZ RW SN CI CM ZW ZM BW NA MU MZ AO LY SD MW MG");
const SOUTH_ASIA = list("IN PK BD LK NP BT MV");
const SOUTHEAST_ASIA = list("SG MY ID TH VN PH KH LA MM BN");
const EAST_ASIA = list("CN JP KR TW HK MO MN");
const OCEANIA = list("AU NZ FJ PG");
const LATAM = ["MX", ...CENTRAL_AMERICA, ...CARIBBEAN, ...SOUTH_AMERICA];

/** Regions by the names posts use. The longest name that fits wins. */
const REGIONS: Record<string, Country[]> = {
  "european union": EU, eu: EU, eea: [...EU, "NO", "IS", "LI"], "european economic area": [...EU, "NO", "IS", "LI"], schengen: [...EU, "NO", "IS", "LI", "CH"],
  europe: EUROPE, european: EUROPE, "western europe": list("GB IE FR DE NL BE LU AT CH ES PT IT"), "eastern europe": list("PL CZ SK HU RO BG UA MD RS HR SI EE LV LT BA ME MK AL BY"), cee: list("PL CZ SK HU RO BG UA MD RS HR SI EE LV LT"),
  nordics: list("SE NO DK FI IS"), nordic: list("SE NO DK FI IS"), scandinavia: list("SE NO DK"), dach: list("DE AT CH"), benelux: list("BE NL LU"), baltics: list("EE LV LT"), balkans: list("RS HR SI BA ME MK AL BG RO GR"),
  emea: [...EUROPE, ...MIDDLE_EAST, ...AFRICA], mena: [...MIDDLE_EAST, ...list("EG MA TN DZ LY SD")], "middle east": MIDDLE_EAST, gulf: GULF, gcc: GULF, africa: AFRICA,
  "north america": NORTH_AMERICA, "north american": NORTH_AMERICA, americas: [...NORTH_AMERICA, ...CENTRAL_AMERICA, ...CARIBBEAN, ...SOUTH_AMERICA], "the americas": [...NORTH_AMERICA, ...CENTRAL_AMERICA, ...CARIBBEAN, ...SOUTH_AMERICA],
  latam: LATAM, "latin america": LATAM, "south america": SOUTH_AMERICA, "central america": CENTRAL_AMERICA, caribbean: CARIBBEAN,
  asia: [...SOUTH_ASIA, ...SOUTHEAST_ASIA, ...EAST_ASIA, ...MIDDLE_EAST, ...list("KZ UZ GE AM AZ")], apac: [...SOUTH_ASIA, ...SOUTHEAST_ASIA, ...EAST_ASIA, ...OCEANIA], "asia pacific": [...SOUTH_ASIA, ...SOUTHEAST_ASIA, ...EAST_ASIA, ...OCEANIA], "asia-pacific": [...SOUTH_ASIA, ...SOUTHEAST_ASIA, ...EAST_ASIA, ...OCEANIA],
  "south asia": SOUTH_ASIA, "southeast asia": SOUTHEAST_ASIA, "south east asia": SOUTHEAST_ASIA, sea: SOUTHEAST_ASIA, "east asia": EAST_ASIA, "northeast asia": EAST_ASIA, "north east asia": EAST_ASIA, "north asia": EAST_ASIA, oceania: OCEANIA, anz: ["AU", "NZ"], "uk & ireland": ["GB", "IE"], "uk and ireland": ["GB", "IE"], "us/canada": ["US", "CA"],
};

const ALIASES: Record<string, Country> = {
  us: "US", usa: "US", "u.s.": "US", "u.s.a.": "US", "u.s": "US", america: "US", "united states of america": "US", stateside: "US", uk: "GB", "u.k.": "GB", britain: "GB", "great britain": "GB", england: "GB", scotland: "GB", wales: "GB", "northern ireland": "GB",
  uae: "AE", "u.a.e.": "AE", emirates: "AE", ksa: "SA", "kingdom of saudi arabia": "SA", bharat: "IN", holland: "NL", "the netherlands": "NL", "czech republic": "CZ", czechia: "CZ", turkey: "TR", türkiye: "TR", "south korea": "KR", korea: "KR", "hong kong": "HK", taiwan: "TW", vietnam: "VN", "viet nam": "VN", russia: "RU", macedonia: "MK", "ivory coast": "CI", palestine: "PS", kosovo: "XK", burma: "MM", swiss: "CH", deutschland: "DE", españa: "ES", brasil: "BR", polska: "PL", österreich: "AT", schweiz: "CH", italia: "IT",
};

/** Cities that turn up alone on job posts, with the country they're in. */
const CITIES: Record<Country, string> = {
  US: "washington|new york|nyc|san francisco|sf|bay area|los angeles|seattle|austin|boston|chicago|denver|atlanta|miami|dallas|houston|san diego|san jose|palo alto|mountain view|menlo park|sunnyvale|philadelphia|portland|washington dc|washington, d.c.|brooklyn|raleigh|phoenix|nashville|salt lake city|minneapolis|detroit|pittsburgh|silicon valley|santa monica|irvine|bellevue|redmond|kirkland|santa clara|san mateo|redwood city|cupertino|foster city|burlingame|oakland|berkeley|charlotte|tampa|orlando|las vegas",
  CA: "toronto|vancouver|montreal|montréal|ottawa|calgary|waterloo|edmonton|halifax|winnipeg|quebec city|mississauga|ontario|british columbia|quebec|québec|alberta|manitoba|saskatchewan|nova scotia|new brunswick|newfoundland|prince edward island", GB: "london|manchester|edinburgh|bristol|cambridge|oxford|leeds|birmingham|glasgow|belfast|liverpool|sheffield|nottingham|newcastle upon tyne|cardiff|leicester|brighton|yorkshire|west midlands", IE: "dublin|cork|galway",
  DE: "berlin|munich|münchen|hamburg|cologne|köln|frankfurt|stuttgart|düsseldorf|leipzig|dresden|hannover|hanover|nuremberg|nürnberg|bremen|dortmund|essen|münster|bavaria|bayern", FR: "paris|lyon|toulouse|marseille|bordeaux|lille|nantes", NL: "amsterdam|rotterdam|utrecht|eindhoven|the hague|den haag", BE: "brussels|bruxelles|antwerp|antwerpen|ghent|gent|leuven", LU: "luxembourg city",
  ES: "madrid|barcelona|valencia|málaga|malaga|seville|sevilla|bilbao|zaragoza", PT: "lisbon|lisboa|porto", IT: "milan|milano|rome|roma|turin|torino|bologna|florence|firenze|naples|napoli", CH: "zurich|zürich|geneva|lausanne|basel|bern", AT: "vienna|wien|graz", SE: "stockholm|gothenburg|malmö", NO: "oslo", DK: "copenhagen", FI: "helsinki",
  PL: "warsaw|warszawa|krakow|kraków|wroclaw|wrocław|gdansk|gdańsk|poznan|poznań|lodz|łódź|katowice", CZ: "prague|praha|brno|ostrava", SK: "bratislava|košice|kosice", SI: "ljubljana", HU: "budapest", RO: "bucharest|cluj|cluj-napoca|iasi", BG: "sofia", GR: "athens|thessaloniki", RS: "belgrade", HR: "zagreb", UA: "kyiv|kiev|lviv", EE: "tallinn", LV: "riga", LT: "vilnius|kaunas", TR: "istanbul|ankara",
  IN: "bengaluru|bangalore|hyderabad|pune|mumbai|navi mumbai|delhi|new delhi|delhi ncr|gurgaon|gurugram|noida|chennai|kolkata|ahmedabad|jaipur|kochi|indore|chandigarh|coimbatore|thiruvananthapuram|trivandrum|lucknow|bhubaneswar|nagpur|surat|vadodara|mohali|visakhapatnam|mysore|mysuru|karnataka|maharashtra|telangana|tamil nadu|kerala|gujarat|west bengal|uttar pradesh|haryana|rajasthan|andhra pradesh", PK: "karachi|lahore|islamabad", BD: "dhaka", LK: "colombo", NP: "kathmandu",
  AE: "dubai|abu dhabi|sharjah", SA: "riyadh|jeddah|dammam|khobar", QA: "doha", KW: "kuwait city", BH: "manama", OM: "muscat", IL: "tel aviv|jerusalem|haifa", EG: "cairo", JO: "amman", LB: "beirut",
  ZA: "cape town|johannesburg|durban|pretoria", NG: "lagos|abuja|ibadan|port harcourt", KE: "nairobi|mombasa", RW: "kigali", UG: "kampala", TZ: "dar es salaam", ET: "addis ababa", SN: "dakar", TN: "tunis", GH: "accra", MA: "casablanca|rabat",
  SG: "", MY: "kuala lumpur|penang", ID: "jakarta|bali", TH: "bangkok|chiang mai", VN: "ho chi minh city|hanoi|saigon|da nang", PH: "manila|cebu|makati|taguig", HK: "", CN: "shanghai|beijing|shenzhen|guangzhou|hangzhou|dalian|chengdu|nanjing", JP: "tokyo|osaka|kyoto", KR: "seoul", TW: "taipei",
  AU: "sydney|melbourne|brisbane|perth|adelaide|canberra|gold coast|hobart|new south wales|queensland|western australia|south australia|tasmania", NZ: "auckland|wellington|christchurch", BR: "são paulo|sao paulo|rio de janeiro|belo horizonte|florianópolis|curitiba", AR: "buenos aires|córdoba", CL: "santiago", CO: "bogotá|bogota|medellín|medellin", PE: "lima", UY: "montevideo", MX: "mexico city|guadalajara|monterrey|cdmx", CR: "san josé, costa rica",
};
const TOWNS = new Set(Object.values(CITIES).flatMap((x) => x.split("|")));
const US_STATES =
  "alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|washington state|west virginia|wisconsin|wyoming";
const US_CODES = /^(AL|AK|AZ|AR|CA|CO|CT|DE|DC|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY)$/;
const CA_CODES = /^(ON|BC|QC|AB|MB|SK|NS|NB)$/;
/** After a town these are a state, though each is some country's code too: "Carlsbad, CA" isn't in Canada, nor "Crystal City, VA" in the Vatican. */
const STATE_AFTER_TOWN = /^(AL|AZ|CA|CO|GA|IL|KY|LA|ME|MD|MA|MN|MS|MO|MT|NE|NC|PA|SC|SD|TN|VA)$/;

let names: Map<string, Country> | null = null;
let codes: Set<Country> | null = null;
/** "germany" → DE: every country's English name, the short names above, and the cities. */
function lookup(): Map<string, Country> {
  if (names) return names;
  names = new Map();
  codes = new Set();
  const english = new Intl.DisplayNames(["en"], { type: "region" });
  for (let a = 65; a < 91; a++)
    for (let b = 65; b < 91; b++) {
      const code = String.fromCharCode(a, b);
      if (code === "EU" || code === "UN" || code === "EZ" || code === "ZZ") continue;
      // codes of the past still have a name ("FX" is France too): the one in use is meant
      if (Intl.getCanonicalLocales(`und-${code}`)[0] !== `und-${code}`) continue;
      let n: string | undefined;
      try {
        n = english.of(code);
      } catch {
        continue;
      }
      if (!n || n === code) continue;
      codes.add(code);
      names.set(n.toLowerCase().replace(/ sar china$| \(.*\)$/g, ""), code);
    }
  for (const [code, cities] of Object.entries(CITIES)) for (const c of cities.split("|").filter(Boolean)) names.set(c, code);
  for (const s of US_STATES.split("|")) names.set(s, "US");
  for (const [n, code] of Object.entries(ALIASES)) names.set(n, code);
  names.set("georgia", "GE"); // the country; "Atlanta, Georgia" is found by its city
  return names;
}

/** A country as a person types it ("India", "UK", "ae"), or null. */
export function countryCode(name: string): Country | null {
  const v = name.trim().toLowerCase().replace(/\s+/g, " ");
  if (!v) return null;
  const hit = lookup().get(v) ?? lookup().get(v.replace(/\.$/, ""));
  if (hit) return hit;
  const code = v.toUpperCase();
  return code.length === 2 && codes!.has(code) ? code : null;
}

const countryNames = new Intl.DisplayNames(["en"], { type: "region" });
export const countryName = (c: Country): string => {
  try {
    return countryNames.of(c) ?? c;
  } catch {
    return c;
  }
};

/** Is this country in that region ("apac", "Latin America")? */
export const inRegion = (region: string, c: Country): boolean => (REGIONS[region.toLowerCase()] ?? []).includes(c);

/** What a person typed as places they work from: countries and regions, as codes. Unknown words are returned apart. */
export function myCountries(words: string[]): { countries: Country[]; unknown: string[] } {
  const out = new Set<Country>();
  const unknown: string[] = [];
  for (const w of words) {
    const v = w.trim().toLowerCase();
    if (!v) continue;
    const region = REGIONS[v];
    const one = countryCode(w);
    if (region) region.forEach((c) => out.add(c));
    else if (one) out.add(one);
    else unknown.push(w.trim());
  }
  return { countries: [...out], unknown };
}

export interface Places {
  /** open to people anywhere in the world */
  anywhere: boolean;
  /** the countries it names; a region counts as all of its countries */
  countries: Country[];
  /** as it's written: "Europe", "UK" */
  named: string[];
}

/** "International House", "Bonifacio Global City", "Global Village Tech Park": a building or a quarter, not the world. */
const NAMED = String.raw`(?! (?:city|village|house|airport|tech\w*|parks?|drive|plaza|cent(?:re|er)s?|towers?|building|business|financial|finance|blvd|boulevard|road|street|st|parkway|trade|hq|headquarters|hub|campus|gateway|square|foundries)\b)`;
const ANYWHERE = new RegExp(String.raw`\b(anywhere(?! in\b)|worldwide|world[- ]wide|global(?:ly)?${NAMED}|any (?:country|location)|all over the world|anywhere in the world|work from anywhere|international(?:ly)?${NAMED})\b`, "i");
const NOISE = /\b(remote(?:ly)?|hybrid|on[- ]?site|in[- ]office|office|only|based|within|residents?|candidates?|applicants?|citizens?|time ?zones?|hours?|anywhere in|the|from|in|must be|preferred|preferably|ideally|open to|full[- ]?time|part[- ]?time|contract(?:or)?|flexible|home|work|first|friendly|or nearby|area|region|metro)\b/gi;

/** The places a location line names: "Remote (US or Canada)", "Berlin, Germany", "LATAM · Europe", "USA Only". */
export function placesIn(location: string): Places {
  const text = String(location ?? "").slice(0, 400);
  const out: Places = { anywhere: ANYWHERE.test(text), countries: [], named: [] };
  if (!text.trim()) return out;
  const found = new Set<Country>();
  const add = (codesFound: Country[], word: string) => {
    codesFound.forEach((c) => found.add(c));
    if (!out.named.some((n) => n.toLowerCase() === word.toLowerCase())) out.named.push(word);
  };
  for (const chunk of text.split(/[;|·•()[\]\n]+|\s[-–—]\s/)) {
    // "Austin, TX" and "Paris, France": the parts of one place, told apart by commas
    const parts = chunk.split(/,|\/|&|\+|\bor\b|\band\b/i).map((p) => p.trim()).filter(Boolean);
    let last: Country | null = null;
    let town = false; // the part before was a name we don't know
    for (const raw of parts) {
      const bare = raw.replace(NOISE, " ").replace(/[^\p{L}\p{N}. '-]/gu, " ").replace(/(?:^|\s)-+|-+(?=\s|$)/g, " ").replace(/\s+/g, " ").trim(); // "-REMOTE, USA- For…"
      const word = lookup().has(bare.toLowerCase()) ? bare : bare.replace(/[.' -]+$/, ""); // "Canada." ends a sentence, "U.S." doesn't
      if (!word) continue;
      const v = word.toLowerCase();
      const afterTown = town;
      town = false;
      if (REGIONS[v]) {
        add(REGIONS[v], word);
        last = null;
        continue;
      }
      // a state or a province right after a city isn't a country of its own (IN is Indiana there, CA California)
      if (last && ((last === "US" && US_CODES.test(word)) || (last === "CA" && CA_CODES.test(word)))) continue;
      const code: Country | null = afterTown && STATE_AFTER_TOWN.test(word) ? "US" : lookup().get(v) ?? (/^[A-Z]{2}$/.test(word) ? (countryCode(word) ?? null) : null);
      if (code) {
        // "Atlanta, Georgia" and "Berlin, Germany" name one place
        if (!(last === "US" && code === "GE")) add([code], word);
        last = last ?? code;
      } else if (US_CODES.test(word)) add(["US"], word);
      else if (CA_CODES.test(word) && parts.length > 1) add(["CA"], word);
      else {
        // words around a place: "United States remote", "Greater London"
        const inside = insideOf(word) ?? dashed(word);
        if (inside) add(inside.codes, inside.word);
        last = inside?.codes.length === 1 ? inside.codes[0] : null;
        town = !inside && word.length > 2 && /^\p{Lu}/u.test(word);
      }
    }
  }
  out.countries = [...found];
  return out;
}

/** The place inside a few words ("Greater London", "US East Coast"), longest name first. */
function insideOf(words: string): { codes: Country[]; word: string } | null {
  const w = words.split(" ");
  for (let n = Math.min(4, w.length); n >= 1; n--)
    for (let i = 0; i + n <= w.length; i++) {
      const part = w.slice(i, i + n).join(" ");
      const v = part.toLowerCase();
      if (REGIONS[v] && v !== "sea") return { codes: REGIONS[v], word: part };
      const code = lookup().get(v);
      // "us" the pronoun isn't the country, and nor are other short words
      if (code && (v.length > 3 || part === part.toUpperCase())) return { codes: [code], word: part };
    }
  return null;
}

/**
 * "India-Pune", "US-TX-Austin", "SGP-Singapore 38 Maxwell Road": how large employers' hiring systems write a place,
 * the country in front. Only a country counts here, never a town: "Winston-Salem" isn't the Salem in India.
 */
function dashed(word: string): { codes: Country[]; word: string } | null {
  const parts = word.split(/[-–—]/).map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) return null;
  const of = parts.map((p) => lookup().get(p.toLowerCase()) ?? null);
  if (of[0] && of.every((c) => c === of[0])) return { codes: [of[0]], word }; // "Mumbai-Pune"
  const inUs = of.includes("US");
  for (const [i, part] of parts.entries()) {
    const first = part.split(" ")[0];
    const name = [part, first].find((x) => x.length > 3 && !TOWNS.has(x.toLowerCase()) && countryCode(x));
    if (name) return countryCode(name) === "GE" && inUs ? { codes: ["US"], word: part } : { codes: [countryCode(name)!], word: name };
    // a code only in front, and none that's a state too ("CA-San Francisco", "IN-Gary")
    if (i === 0 && /^[A-Z]{2,3}$/.test(part) && !US_CODES.test(part) && countryCode(part)) return { codes: [countryCode(part)!], word: part };
  }
  return inUs ? { codes: ["US"], word } : null;
}

/** May someone who works from one of `mine` take it, going by the places it names? */
export function openTo(mine: Country[], p: Places): "yes" | "no" | "unsaid" {
  if (p.anywhere) return "yes";
  if (!p.countries.length || !mine.length) return "unsaid";
  return mine.some((c) => p.countries.includes(c)) ? "yes" : "no";
}

// ---------------------------------------------------------------- limits in the text of a post

const PLACE = "((?:the )?[A-Z][\\p{L}.]*(?:[ -](?:&|and|or|[A-Z][\\p{L}.]*)){0,4}|EU|US|UK|USA|UAE)(?!\\p{L})(?![ -](?:business |working |core )?(?:time ?zones?|hours|time)\\b)";
/** The words around a place in either case ("Must live in", "must live in"); the place itself needs its capital. */
const said = (s: string) => new RegExp(s.replace(/\{([a-z])\}/g, (_, c: string) => `[${c.toUpperCase()}${c}]`).replace("PLACE", PLACE), "u");
const WHO = "(?:candidates|applicants|contractors|freelancers|people|residents|individuals|talent|those)";
const LIMITS: RegExp[] = [
  said("\\b(?:{m}ust|{n}eed to|{h}ave to|{s}hould) (?:be |currently |physically |legally ){0,4}(?:based|located|living|reside|residing|live|resident)s? (?:in|within) PLACE"),
  said(`\\b(?:{o}nly|{e}xclusively) (?:open to|considering|accepting|hiring|for) ${WHO}? ?(?:based |located |living )?(?:in|from|within|of) PLACE`),
  said(`\\b(?:{o}pen|{a}vailable) (?:only )?to ${WHO} (?:based |located |living )?(?:in|from|within|of) PLACE`),
  said("\\b(?:{c}andidates|{a}pplicants|{c}ontractors|{f}reelancers) (?:must|should) (?:be )?(?:based|located|reside|live|residing) (?:in|within) PLACE"),
  said(`\\bPLACE[- ](?:based )?${WHO} only\\b`),
  /\b(US|USA|UK|EU|EMEA|LATAM|APAC|Canada|India|Europe|Germany|Australia)[- ](?:only|based only)\b/u,
];

/** Where a post's text says you must be, when it says so in as many words. */
export function limitsIn(text: string): (Places & { said: string }) | null {
  for (const re of LIMITS) {
    const m = re.exec(text);
    if (!m) continue;
    const p = placesIn(m[1]);
    if (p.countries.length) return { ...p, said: m[0].replace(/\s+/g, " ").slice(0, 120) };
  }
  return null;
}

// ---------------------------------------------------------------- time zones

/** "London time", "five hours with New York": a city whose working day is meant. */
const CITY_DAYS: [string, number][] = [
  ["san francisco|los angeles|seattle|vancouver|california", -8], ["denver", -7], ["chicago|austin|dallas|houston|mexico city", -6], ["new york|nyc|boston|toronto|miami|atlanta|washington", -5], ["são paulo|sao paulo|buenos aires", -3],
  ["london|dublin|lisbon|edinburgh|manchester", 0], ["berlin|paris|madrid|amsterdam|rome|milan|vienna|zurich|stockholm|oslo|copenhagen|warsaw|prague|brussels|budapest|barcelona|munich", 1], ["athens|helsinki|kyiv|bucharest|sofia|tallinn|riga|vilnius|cairo|johannesburg|cape town|tel aviv", 2],
  ["istanbul|riyadh|nairobi", 3], ["dubai|abu dhabi", 4], ["mumbai|delhi|bangalore|bengaluru|hyderabad|pune|chennai", 5.5], ["bangkok|jakarta|hanoi", 7], ["singapore|beijing|shanghai|hong kong|manila|kuala lumpur|taipei|perth", 8], ["tokyo|seoul", 9], ["sydney|melbourne|brisbane", 10], ["auckland|wellington", 12],
];
const CITY_NAMES = CITY_DAYS.map(([names]) => names).join("|");
const CITY_DAY = new RegExp(`\\b(${CITY_NAMES}) (?:time|hours|working hours|business hours|office hours)\\b|\\b(?:hours?|overlap\\w*|time ?zone)\\b[^.\\n]{0,25}\\b(?:with|of|as|in) (?:our (?:team|office) in )?(${CITY_NAMES})\\b`, "i");

/** Hours from UTC, as posts abbreviate them; daylight saving makes each an hour more or less in summer. */
const ZONES: [RegExp, number, string][] = [
  [/\b(?:PST|PDT)\b|(?:\d ?(?:[ap]\.?m\.? ?)?|\b(?:in|with|on|to) |\bET ?[/&] ?)\bPT\b(?! ?[<>/–-])|\bPT (?:hours|time|zone|business|working|working)\b|\bpacific (?:standard |daylight )?time\b|\bwest coast (?:hours|time)\b|\bUS pacific\b|\d\s?(?:[ap]\.?m\.?)? pacific\b(?=\s*(?:[,.;:)\n]|$|time|hours|business|working|or\b|and\b|to\b))/i, -8, "US Pacific"],
  [/\b(?:MST|MDT)\b|\bmountain (?:standard |daylight )?time\b|\bUS mountain\b|\d\s?(?:[ap]\.?m\.?)? mountain\b(?=\s*(?:[,.;:)\n]|$|time|hours|business|working|or\b|and\b|to\b))/i, -7, "US Mountain"],
  [/\b(?:CST|CDT)\b|\bcentral (?:standard |daylight )?time\b|\bUS central\b|\d\s?(?:[ap]\.?m\.?)? central\b(?=\s*(?:[,.;:)\n]|$|time|hours|business|working|or\b|and\b|to\b))(?! europe)/i, -6, "US Central"],
  [/\b(?:EST|EDT)\b|(?:\d ?(?:[ap]\.?m\.? ?)?|\b(?:in|with|on|to) )\bET\b|\bET (?:hours|time|zone|business|working)\b|\beastern (?:standard |daylight )?time\b|\beast coast (?:hours|time)\b|\bUS eastern\b|\d\s?(?:[ap]\.?m\.?)? eastern\b(?=\s*(?:[,.;:)\n]|$|time|hours|business|working|or\b|and\b|to\b))(?! europe)/i, -5, "US Eastern"],
  [/\b(?:BRT)\b/i, -3, "Brazil"],
  [/\b(?:CET|CEST)\b|\bcentral european (?:summer |standard |working |business |office )?(?:time|hours)\b/i, 1, "Central European"],
  [/\b(?:EET|EEST)\b|\beastern european (?:summer |standard |working |business |office )?(?:time|hours)\b/i, 2, "Eastern European"],
  // "+ GST" is a tax in Australia, India, Singapore and Canada
  [/(?:\d ?(?:[ap]\.?m\.? ?)?|\bhours? in |\boverlap with )\bGST\b|\bGST (?:hours|time|zone|business|working)\b|\bgulf (?:standard )?time\b/i, 4, "Gulf"],
  [/\bIST\b|\bindian? (?:standard )?time\b/i, 5.5, "India"],
  [/\bSGT\b|\bsingapore time\b/i, 8, "Singapore"],
  [/\bJST\b/i, 9, "Japan"],
  [/\b(?:AEST|AEDT|AET)\b/i, 10, "Australian Eastern"],
  [/\b(?:BST)\b|\b(?:UK|british|london) (?:time|hours)\b/i, 0, "UK"],
];
const AREAS: [RegExp, number, number, string][] = [
  [/\b(?:US|U\.S\.|USA|american|north america(?:n)?) (?:business |working |core )?(?:time ?zones?|hours|time)\b/i, -8, -5, "US"],
  [/\b(?:EU|european?|EMEA) (?:business |working |core )?(?:time ?zones?|hours|time)\b/i, 0, 2, "European"],
  [/\b(?:APAC|asian?) (?:business |working |core )?(?:time ?zones?|hours|time)\b/i, 5.5, 10, "Asian"],
  [/\b(?:LATAM|latin american?) (?:time ?zones?|hours|time)\b/i, -6, -3, "Latin American"],
];

export interface Zone {
  /** UTC offsets it works in, from west to east */
  from: number;
  to: number;
  /** hours a day it asks you to share with them, when it says */
  overlap: number | null;
  name: string;
  said: string;
}

/** The working hours a post asks for: "EST ±3 hours", "4 hours overlap with PST", "UTC-5 to UTC+1", "US time zones". */
export function zoneIn(text: string): Zone | null {
  const t = String(text ?? "").slice(0, 6000);
  const utc = [...t.matchAll(/\b(?:UTC|GMT)\s?([+-−–]\s?\d{1,2})(?::(\d{2}))?/gi)].map((m) => {
    const h = Number(m[1].replace(/\s/g, "").replace(/[−–]/, "-"));
    return { h: h + (m[2] ? Math.sign(h || 1) * (Number(m[2]) / 60) : 0), at: m.index, len: m[0].length };
  });
  let base: { from: number; to: number; name: string; at: number; len: number } | null = null;
  const valid = utc.filter((u) => u.h >= -12 && u.h <= 14);
  if (valid.length) {
    const near = valid.filter((u) => u.at - valid[0].at < 60);
    base = { from: Math.min(...near.map((u) => u.h)), to: Math.max(...near.map((u) => u.h)), name: near.length > 1 ? `UTC${sign(Math.min(...near.map((u) => u.h)))} to UTC${sign(Math.max(...near.map((u) => u.h)))}` : `UTC${sign(near[0].h)}`, at: near[0].at, len: near[near.length - 1].at + near[near.length - 1].len - near[0].at };
  }
  if (!base)
    for (const [re, from, to, name] of AREAS) {
      const m = re.exec(t);
      if (m) {
        base = { from, to, name: `${name} hours`, at: m.index, len: m[0].length };
        break;
      }
    }
  if (!base)
    for (const [re, off, name] of ZONES) {
      // the short forms count only in capitals: "ist" is German, "est." is when a firm began, "pt" is part-time
      const m = [...t.matchAll(new RegExp(re, "gi"))].find((x) => !/(?:^|[^a-z])(?:[a-z]{2,4})$/i.test(x[0]) || /[A-Z]{2,4}$/.test(x[0]) || / (?:time|hours|pacific|mountain|central|eastern)$/i.test(x[0]));
      if (m) {
        base = { from: off, to: off, name: `${name} time`, at: m.index, len: m[0].length };
        break;
      }
    }
  if (!base) {
    const m = CITY_DAY.exec(t);
    const city = (m?.[1] ?? m?.[2])?.toLowerCase();
    const off = city && CITY_DAYS.find(([names]) => names.split("|").includes(city))?.[1];
    if (m && typeof off === "number") base = { from: off, to: off, name: `${m[1] ?? m[2]} time`, at: m.index, len: m[0].length };
  }
  if (!base) return null;
  const around = t.slice(Math.max(0, base.at - 70), base.at + base.len + 50);
  const give = /(?:±|\+\/-|\+-|within|plus or minus)\s?(\d{1,2})(?:\s?[-–]\s?\d{1,2})?\s?(?:h|hrs?|hours?)\b/i.exec(around);
  const share = /(\d{1,2})(?:\s?[-–+]\s?\d{0,2})?\s?(?:h|hrs?|hours?)\s(?:of |daily |a day |per day |minimum ){0,3}(?:overlap|shared)|overlap (?:of |by |with )?(?:at least |a minimum of |minimum )?(\d{1,2})\s?(?:h|hrs?|hours?)/i.exec(around);
  const more = give ? Number(give[1]) : 0;
  const overlap = share ? Number(share[1] ?? share[2]) : null;
  return { from: base.from - more, to: base.to + more, overlap: overlap && overlap <= 9 ? overlap : null, name: base.name, said: around.replace(/\s+/g, " ").trim().slice(0, 120) };
}
const sign = (n: number) => `${n < 0 ? "−" : "+"}${Math.abs(n)}`;

/** Hours between two working days, the short way round the clock. */
export function hoursApart(mine: number, z: Pick<Zone, "from" | "to">): number {
  if (mine >= z.from && mine <= z.to) return 0;
  const d = (a: number, b: number) => {
    const x = Math.abs(a - b) % 24;
    return Math.min(x, 24 - x);
  };
  return Math.min(d(mine, z.from), d(mine, z.to));
}

/** A time zone's hours from UTC now ("Asia/Kolkata" → 5.5), or null when it isn't one. */
export function offsetOf(zone: string, at = new Date()): number | null {
  try {
    const part = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "longOffset" }).formatToParts(at).find((p) => p.type === "timeZoneName")?.value ?? "";
    const m = /GMT(?:([+-])(\d{2}):(\d{2}))?/.exec(part);
    if (!m) return null;
    return m[1] ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) + Number(m[3]) / 60) : 0;
  } catch {
    return null;
  }
}

/** "India, United Kingdom": what the places typed came to, for the form. */
export const placesSaid = (words: string[]): string => {
  const { countries } = myCountries(words);
  return countries.length > 6 ? `${countries.length} countries` : countries.map(countryName).join(", ");
};
