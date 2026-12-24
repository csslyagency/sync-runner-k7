/**
 * Industries a listing's employer works in, told from how it describes itself. Used only for the
 * ones somebody prefers or leaves out; a word in passing ("health insurance" among the benefits)
 * says nothing about an employer. Browser-safe.
 */
export const INDUSTRIES = {
  fintech: "Finance and payments",
  health: "Healthcare",
  education: "Education",
  ecommerce: "Shops and e-commerce",
  crypto: "Crypto and blockchain",
  gambling: "Gambling and betting",
  adult: "Adult content",
  defence: "Defence and weapons",
  gaming: "Video games",
  security: "Cybersecurity",
  ai: "AI",
  devtools: "Developer tools",
  marketing: "Advertising and marketing",
  media: "Media and entertainment",
  travel: "Travel and hospitality",
  property: "Property and construction",
  logistics: "Logistics and transport",
  energy: "Energy and climate",
  legal: "Legal",
  hr: "Hiring and HR",
  telecom: "Telecoms",
  agriculture: "Agriculture and food",
  government: "Government",
  nonprofit: "Charities and non-profits",
  tobacco: "Tobacco and vaping",
} as const;
export type Industry = keyof typeof INDUSTRIES;
export const isIndustry = (x: unknown): x is Industry => typeof x === "string" && Object.hasOwn(INDUSTRIES, x);

const WORDS: [Industry, RegExp][] = [
  ["fintech", /\bfin-?tech\b|\bpayments? (?:platform|company|infrastructure|processor|provider)\b|\bneo-?banks?\b|\bbanking (?:platform|app|software)\b|\blending platform\b|\binsur-?tech\b|\bwealth-?tech\b|\bfinancial (?:services|technology|infrastructure|institutions)\b|\btrading (?:platform|firm)\b/gi],
  ["health", /\bhealth-?tech\b|\bdigital health\b|\bhealth ?care\b|\btele-?(?:health|medicine)\b|\bmed-?tech\b|\bmedical (?:devices?|software|records|practice)\b|\bhospitals?\b|\bclinics?\b|\bpatients?\b|\bpharma\w*\b|\bbiotech\w*\b/gi],
  ["education", /\bed-?tech\b|\be-?learning\b|\bonline (?:courses?|learning|education)\b|\beducation (?:company|platform|technology)\b|\bstudents and teachers\b|\bschools\b|\buniversit(?:y|ies)\b/gi],
  ["ecommerce", /\be-?commerce\b|\bonline (?:shops?|stores?|retail\w*|marketplace)\b|\bmarketplaces?\b|\bretailers?\b|\bd2c\b|\bdirect[- ]to[- ]consumer\b/gi],
  ["crypto", /\bcrypto(?:currenc(?:y|ies))?\b(?!graph)|\bblockchains?\b|\bweb ?3\b|\bde-?fi\b|\bnfts?\b|\bstablecoins?\b|\bbitcoin\b|\bethereum\b|\bsolana\b/gi],
  ["gambling", /\bi-?gaming\b|\bgambling\b|\bcasinos?\b|\bsports? ?book\b|\bsports betting\b|\bbetting\b|\bpoker\b|\blotter(?:y|ies)\b|\bslots? games?\b/gi],
  ["adult", /\badult (?:content|entertainment|industry|websites?|platform)\b|\bnsfw\b|\bporn\w*\b|\bescorts?\b|\bcam (?:site|models?)\b/gi],
  ["defence", /\bdefen[cs]e (?:contractor|industry|tech\w*|company|sector|systems|and intelligence|customers|startup)\b|\bdepartment of (?:defense|war)\b|\bmilitary\b|\bwarfighters?\b|\bweapons?\b|\bmunitions?\b|\bnational security\b|\bdod\b/gi],
  ["gaming", /\bvideo ?games?\b|\bgame (?:studio|developer|development|engine|publisher)\b|\bgaming (?:company|studio|platform)\b|\bmobile games?\b|\besports?\b/gi],
  ["security", /\bcyber ?-?security\b|\binfosec\b|\bsecurity (?:platform|company|software|startup|vendor)\b|\bthreat (?:detection|intelligence)\b/gi],
  ["ai", /\bai (?:company|startup|lab|platform|agents?|assistant|native|infrastructure|products?)\b|\bfoundation models?\b|\bgenerative ai\b|\bmachine learning (?:company|platform)\b/gi],
  ["devtools", /\bdeveloper (?:tools?|platform|experience)\b|\bdev ?tools?\b|\bapi platform\b|\bopen[- ]source (?:company|platform|database|project)\b|\bcloud infrastructure\b/gi],
  ["marketing", /\bad-?tech\b|\bmar-?tech\b|\b(?:digital |creative |marketing |advertising |performance )?(?:marketing|advertising|creative) agency\b|\badvertis(?:ers?|ing platform)\b|\binfluencer marketing\b/gi],
  ["media", /\bstreaming (?:service|platform)\b|\bmedia company\b|\bpublish(?:er|ing house)\b|\bnews(?:room|paper)\b|\bfilm studio\b|\bmusic (?:industry|platform|label)\b|\bentertainment\b/gi],
  ["travel", /\btravel (?:company|platform|tech|agency|industry)\b|\bhospitality\b|\bhotels?\b|\bairlines?\b|\bvacation rentals?\b|\bbooking platform\b/gi],
  ["property", /\bprop-?tech\b|\breal[- ]estate\b|\bconstruction (?:industry|company|tech|software)\b|\bmortgages?\b|\bproperty management\b/gi],
  ["logistics", /\blogistics\b|\bsupply chain\b|\bfreight\b|\bshipping (?:company|platform|carriers?)\b|\bfleet\b|\bmobility (?:company|platform)\b|\blast[- ]mile\b/gi],
  ["energy", /\brenewables?\b|\bsolar\b|\bclimate ?-?tech\b|\bclean energy\b|\benergy (?:company|sector|grid|storage|transition)\b|\boil (?:and|&) gas\b|\bev charging\b/gi],
  ["legal", /\blegal ?-?tech\b|\blaw firms?\b|\blegal (?:services|software|industry)\b/gi],
  ["hr", /\bhr ?-?tech\b|\bhr software\b|\brecruit(?:ment|ing) (?:platform|software|agency|firm)\b|\bstaffing (?:agency|firm|company)\b|\btalent (?:platform|marketplace)\b/gi],
  ["telecom", /\btele-?com\w*\b|\bisp\b|\bmobile (?:operator|network)\b|\bvoip\b|\b5g\b/gi],
  ["agriculture", /\bag-?tech\b|\bagricultur\w+\b|\bfarm(?:s|ers|ing)\b|\bfood ?-?tech\b|\brestaurants?\b|\bgrocer(?:y|ies)\b/gi],
  ["government", /\bgov-?tech\b|\b(?:federal|state|local) government\b|\bpublic sector\b|\bgovernment (?:agenc(?:y|ies)|contracts?|clients?)\b/gi],
  ["nonprofit", /\bnon-?profits?\b|\bnot[- ]for[- ]profit\b|\bcharit(?:y|ies|able)\b|\b501\(c\)|\bngo\b/gi],
  ["tobacco", /\btobacco\b|\bvap(?:e|es|ing)\b|\bcigarettes?\b|\bnicotine\b/gi],
];
/** What every employer writes about its benefits and its fairness, whatever it does. */
const NOT_THEIR_TRADE = /\b(?:health(?:care)?|medical|dental|vision|life|travel|disability)(?:,? (?:and |& )?(?:health(?:care)?|medical|dental|vision|life|disability))* (?:insurance|coverage|plans?|benefits?|cover|stipend|allowance|leave|reasons|conditions?|condition)\b|\b(?:protected )?(?:veteran|military)(?: (?:and|or) veteran)? (?:status|leave|service|spouses?)\b|\bmilitary\b(?=[^.\n]{0,60}\b(?:status|leave|discrimination|characteristic)\b)|\beducation (?:allowance|stipend|budget|assistance)\b|\b(?:computer science|bachelor|master|degree)[^.\n]{0,60}\buniversit(?:y|ies)\b|\buniversit(?:y|ies) degree\b/gi;

/** The industries a text is about: in its title or opening words, or said more than once. */
export function industriesIn(title: string, text: string): Industry[] {
  const t = text.slice(0, 6000).replace(NOT_THEIR_TRADE, " ");
  const opening = t.slice(0, 700);
  return WORDS.filter(([, re]) => {
    re.lastIndex = 0;
    if (new RegExp(re.source, "i").test(title)) return true;
    const n = t.match(re)?.length ?? 0;
    return n >= 2 || (n === 1 && new RegExp(re.source, "i").test(opening));
  }).map(([id]) => id);
}
