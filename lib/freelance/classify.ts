import type { Found } from "./fetch";
import type { BusinessProfile } from "./profile";

/**
 * What kind of work a listing is, how fresh, how risky and how well it fits, by rules a person can
 * read (the reason is stored with it). Nothing here calls an AI; the AI can be asked later for the
 * ones left "uncertain".
 */

export type OpportunityClass =
  | "freelance"
  | "contract"
  | "b2b"
  | "part_time"
  | "fixed_term"
  | "consulting"
  | "agency"
  | "retainer"
  | "staff_augmentation"
  | "full_time"
  | "internship"
  | "irrelevant"
  | "uncertain";

export const CLASS_LABEL: Record<OpportunityClass, string> = {
  freelance: "Freelance",
  contract: "Contract",
  b2b: "B2B contract",
  part_time: "Part-time",
  fixed_term: "Fixed-term",
  consulting: "Consulting",
  agency: "Agency project",
  retainer: "Retainer",
  staff_augmentation: "Staff augmentation",
  full_time: "Full-time",
  internship: "Internship",
  irrelevant: "Not work",
  uncertain: "Unclear",
};

/** The kinds this workspace collects; full-time roles and internships belong to Regular Jobs. */
export const FREELANCE_CLASSES: OpportunityClass[] = ["freelance", "contract", "b2b", "part_time", "fixed_term", "consulting", "agency", "retainer", "staff_augmentation", "uncertain"];

export interface Classified {
  cls: OpportunityClass;
  confidence: number;
  reason: string;
}

/** Somebody who can be hired: what a client looks for, and what a freelancer says they are. */
const DOER = "(?:developer|dev|coder|interpreter|moderator|engineer|designer|writer|editor|translator|marketer|consultant|architect|accountant|bookkeeper|illustrator|photographer|videographer|animator|tutor|teacher|assistant|analyst|programmer|specialist|expert|manager|coder|nurse|recruiter|producer|strategist|copywriter|artist|coach|trainer|lawyer|attorney|administrator|tester)s?";
const COMPANY = "(?:agency|agencies|studios?|(?:architecture|architects?|engineering|law|accounting|consulting|design|construction|software|tech\\w*|it|marketing|pr|research|survey\\w*|outsourcing|service|audit) firms?|(?:software|web|it|it service|tech\\w*|service|outsourcing|bpo|translation|event|marketing|video|construction|cleaning|security|catering) (?:company|companies|providers?)|outsourcing partners?|software house|dev(?:elopment)? shop|(?:development|delivery|technology|tech|implementation|technical|agency|production|design|engineering|build) partners?|consultancy|production (?:company|house)|development company|software company|web company)";

/** "Contract" as the work's subject, not its terms: a contracts manager, a smart contract, "review client contracts". */
const ABOUT_CONTRACTS = /\bsmart[- ]contracts?\b|\bcontracts? (?:manag\w+|administrat\w+|specialists?|analysts?|lawyers?|attorneys?|counsel|negotiat\w+|coordinat\w+|officers?|law|draft\w+|review\w*|lifecycle|compliance|templates?|value|award\w*|bidding|terms and|execution|preparation|proposals?)\b|\b(?:review|draft|negotiat|manag|sign|prepar|execut|administ|approv|analy[sz])\w*[^.\n]{0,30}\bcontracts?\b(?! (?:role|position|basis))|\b(?:client|customer|vendor|supplier|commercial|government|service|employment|sales|enterprise|legal|construction|procurement) contracts?\b(?! (?:role|position|basis|work))|\bcontractual\b|\b(?:main|general|principal|prime|building|construction|civil|electrical|mechanical|roofing|painting|turnkey|licensed|epc|mep) contractors?\b|\bcontracting (?:llc|co\b|company|firm|ltd|group)\b|\bcontract (?:template|law|value|terms)\b/gi;
/** Freelance work as somebody's past, or as what isn't wanted. */
const PAST_FREELANCE = /\bfreelanc\w+ (?:projects?|work|experience|jobs?)[^.\n]{0,20}\bcounts?\b|\bfreelanc\w+[^.\n]{0,30}\b(?:experience|background|is a plus|welcome too|portfolio counts|years)\b|\b(?:experience|background|worked|working|history|previous(?:ly)?|former|past|portfolio)\b[^.\n]{0,40}\bfreelanc\w+\b|\b(?:no|not a?|isn't a?|instead of|rather than|never) freelanc\w+\b|\b(?:manag|coordinat|brief|hir|pay|onboard|supervis|direct)\w* (?:a |our |the |of |with )?(?:team of |network of |pool of )?(?:external )?freelanc\w+\b|\bfreelancers?(?:'|’)? (?:invoices?|network|platform|marketplace)\b/gi;

/** It asks for an agency, a studio or a partner company to do the work. */
export const ASKS_AGENCY = new RegExp(
  `\\b(?:looking for|seeking|searching for|in search of|need(?:s|ed|ing)?|want(?:s|ed)?|hire|hiring|find|engage|appoint\\w*|partner with|work with|shortlist\\w*|quotes? from|proposals? from|invit\\w+|call(?:ing|s)? for|know|recommend)(?: (?!recruit|staffing|employment|travel|estate|temp|(?:in|at|for|with|from|to|of|by|who|that|on|into|via|our|within|as)\\b)[\\w/&,'’+-]+){0,6} ${COMPANY}\\b(?! (?:experience|background|side|environment|world|setting|life|owner|founder|model|clients))` +
    `|\\b${COMPANY} (?:wanted|needed|required|sought)\\b|\\btender(?:ing|ed)?\\b[^.\\n]{0,50}\\bto (?:an? )?(?:[\\w-]+ ){0,3}${COMPANY}\\b|\\b(?:rfp|rfq|request for (?:proposals?|quotations?)|invitation to tender|call for tenders?)\\b` +
    `|\\bsub-?contract(?:ors?|ing)?\\b|\\bwhite[- ]label\\b|\\boverflow (?:work|projects?|capacity)\\b|\\b(?:want|looking|plan\\w*|need|decided|like) to outsource\\b|\\boutsource (?:this|the|our|it)\\b|\\b(?:take|hand|pass)(?:ing)? (?:this |the |a )?(?:whole )?(?:project|build|client)? ?over (?:from us|to another)\\b`,
  "i",
);

interface Sign {
  cls: OpportunityClass;
  /** says so in as many words, anywhere in the post */
  re: RegExp;
  what: string;
}

/** What a post says it does NOT want or offer: "no agencies", "we can't engage anyone on C2C", "please don't apply as a contractor". */
const REFUSALS = /\b(?:no|not|never|without|isn['’]?t|aren['’]?t|can(?:no|['’]|)t|won['’]?t|don['’]?t|doesn['’]?t|unable to|rather than|instead of)\b(?:(?!\b(?:but|only|just|permanent|full[- ]time|employees?|employment|salaried|if|unless|until|worry|hesitate|matter|mind)\b)[^.;:!?\n]){0,55}?\b(?:agenc(?:y|ies)|studios?|dev shops?|software houses?|vendors?|third[- ]part(?:y|ies)|c2c|corp[- ]to[- ]corp|1099|contractors?|freelancers?|freelance basis|contract (?:role|position|job)s?|outsourc\w+)\b(?:(?: or|,| and|\/| nor) (?:on (?:a )?)?(?:(?:third[- ]party|recruitment|staffing) )?(?:agenc(?:y|ies)|studios?|vendors?|c2c|corp[- ]to[- ]corp|1099|contractors?|freelancers?|w-?2|recruiters?)\b){0,3}/gi;
/** "Please don't apply as a contractor", "we can't engage anyone through C2C": only employees. */
export const NO_CONTRACTORS = /\b(?:can(?:no|['’]|)t|won['’]?t|don['’]?t|do not|will not|unable to|not able to) (?:\w+ ){0,2}(?:engage|hire|accept|consider|work|take|use|employ|apply|want|offer|onboard|support|allow|do)\b[^.;\n]{0,35}\b(?:c2c|corp[- ]to[- ]corp|1099|contractors?|freelancers?|(?:on a )?freelance basis)\b|\bas an? w-?2 employee\b|\bnot (?:open to|suitable for|for) (?:contractors|freelancers)\b/i;
export const withoutRefusals = (s: string): string => s.replace(REFUSALS, " ");

const PART_TIME: Sign = { cls: "part_time", re: /\bpart[- ]time\b|\b(?:[4-9]|[12]\d|30)(?:\s?(?:-|–|to)\s?\d{1,2})?\s?(?:h|hrs?|hours?)\s?(?:\/|per|a|each)\s?week\b/i, what: "part-time" };
/** A price for the whole job, and not a budget somebody looks after. */
const FIXED_PRICE: Sign = { cls: "freelance", re: /(?<!\b(?:manag|own|run|handl|marketing|ads?|media|your|with a|annual|campaign)\w{0,3} (?:an? |the |our )?)\b(?:budget|fixed(?:[- ](?:price|fee))|flat fee|total fee|project fee)\b\W{0,3}(?:is |of |for this |for it |around |about |approx\.? ?|up to |between |roughly |~ ?){0,3}(?:[$€£₹]|(?:usd|eur|gbp|inr|aed)\b)?\s?\d[\d,.]*(?!\s?k?\s?(?:-|–|to)?[\s\d$€£,.k]{0,12}\s?(?:\/|per|a|an|pa|p\.a)\s?(?:h|hr|hour|day|week|month|mo|year|yr|annum)\b)|\b\d[\d,. ]*\s?(?:usd|eur|gbp|inr|aed|\$|€|£) (?:fixed|flat)\b|[$€£₹]\s?\d[\d,.]*\s?k? (?:fixed|flat)\b/i, what: "work at a fixed price" };

/** What says the kind of work outright, most telling first. */
const SIGNS: Sign[] = [
  { cls: "staff_augmentation", re: /\bstaff(?:ing)?[- ]augment\w*|\b(?:team|resource|capacity) (?:extension|augmentation)\b|\bbody[- ]?(?:leasing|shopping)\b/i, what: "staff augmentation" },
  { cls: "retainer", re: /\b(?:on|for|as|to) an? (?:\w+ ){0,3}retainer\b|\b(?:monthly|ongoing|rolling|small|long[- ]term|part[- ]time) retainer\b|\bretainer (?:basis|agreement|contract|model|arrangement|engagement|of|role|work|client|position)\b|\b(?:on|a) retained basis\b|\bretainer\b[^.\n]{0,25}\b(?:per|a|each|\/) ?month\b/i, what: "a retainer" },
  {
    cls: "agency",
    re: ASKS_AGENCY,
    what: "an agency or development partner",
  },
  { cls: "b2b", re: /\bb2b[- ](?:contract|basis|agreement|cooperation|collaboration|only|model|rate|terms|form|invoice|employment|engagement)\w*\b|\bon (?:a )?b2b\b|\b(?:contract|employment|cooperation|agreement|type|form|basis)(?: type)?:? ?\(?b2b\b|\bb2b\b[^.\n]{0,20}(?:\bvat\b|\bnet\b|\bpln\b|\/ ?h\b)|\bvat\b[^.\n]{0,20}\bb2b\b|\bb2b (?:or|\/|and) (?:uop|umowa|contract|permanent|employment)\b/i, what: "a B2B contract" },
  { cls: "fixed_term", re: /\bfixed[- ]term\b|\b(?:maternity|parental|paternity|sick)(?: leave)?[- ](?:cover|leave cover|replacement)\b|\bcover(?:ing)? (?:for )?(?:a |an )?(?:maternity|parental)\b|\btemporary (?:role|position|job|contract|employment|cover|staff|post|basis|assignment|replacement|work|employee)\b|\bftc\b|\bseasonal (?:role|position|job|work|staff|contract|employment)\b|\bsecondment\b|\btemp[- ]to[- ]perm\w*\b|\btemp (?:role|job|position|cover)\b/i, what: "a fixed term" },
  { cls: "contract", re: /\b\d+\s?(?:-|–|to)?\s?\d*[- ]?(?:month|week)s?[- ](?:\w+ ){0,2}contract\b|\b(?:initial|rolling|short[- ]term|long[- ]term|hourly|day[- ]rate|remote|full[- ]time|w-?2|c2c|1099) contract\b|\bcontract (?:role|position|job|basis|work|opportunity|engagement|assignment|length|duration|period|term|rate|type|to hire|extension|only|gig|for)\b|\bcontract[- ]to[- ](?:hire|perm\w*)\b|\bon (?:a )?contract\b|\b(?:as|for|hire|hiring|need|seeking|looking for) (?:an? )?(?:\w+ ){0,3}contractors?\b|\bindependent contractors?\b|\b(?:outside|inside) ir ?35\b|\b1099\b|\bc2c\b|\bcorp[- ]to[- ]corp\b|\bday rate\b|\binterim (?:role|position|\w+ (?:manager|director|officer|lead))\b|\bcontractor (?:role|position|agreement|basis|wanted|needed)\b/i, what: "contract work" },
  { cls: "freelance", re: new RegExp(`\\bfreelanc\\w*\\b(?: (?:basis|gig|project|work|role|position|contract|job|assignment|opportunity|[\\w/+#.&-]+ ${DOER}|${DOER}))|\\b(?:looking for|need|seeking|hire|hiring|want|find)(?: \\w+){0,5} freelancers?\\b|\\bfreelancers? (?:wanted|needed|required|sought|for|to|who|with)\\b|\\bon a freelance\\b|\\bfreelance\\b[^.\\n]{0,30}\\b(?:project|paid|per|rate|invoice)\\b|\\b(?:one[- ]off|fixed[- ]price|small paid|paid) (?:project|gig|job)\\b|\\b(?:type|payment|terms)\\W{1,3}(?:hourly|fixed)\\b|\\bestimated (?:time|budget)\\b|\\b(?:less|more) than \\d{2} ?h(?:ou)?rs?\\W{0,2}(?:per |a )?(?:week|wk)\\b`, "i"), what: "freelance work" },
  FIXED_PRICE,
  { cls: "consulting", re: /\bfractional\b|\bconsult(?:ing|ancy|ant) (?:basis|engagement|project|assignment|gig|arrangement|agreement|contract|hours)\b|\b(?:looking for|need|seeking|hire|hiring|want|engage)(?: (?!consulting|consultancy)[\w/-]+){0,5} (?:consultant|advis[eo]r)s?\b|\badvisory (?:role|position|board|capacity|basis)\b|\b(?:experts?|specialists?|someone|professionals?|person)\b[^.\n]{0,25}\bto advise\b|\b(?:paid )?expert (?:calls?|interviews?)\b|\b(?:consultant|advis[eo]r)s? (?:wanted|needed|required|sought)\b|\bas an? (?:external |independent |outside )?(?:consultant|advis[eo]r)\b/i, what: "consulting" },
  PART_TIME,
];
/** One word of it, early in the post: enough to show it, not enough to be sure. */
const HINTS: Sign[] = [
  { cls: "freelance", re: /\bfreelanc(?:e|er|ers|ing)\b/i, what: "freelance" },
  { cls: "contract", re: /\bcontract(?:or|ors)?\b/i, what: "contract" },
  { cls: "fixed_term", re: /\btemporary\b/i, what: "a fixed term" },
  { cls: "consulting", re: /\b(?:consultant|consulting|advisor)\b/i, what: "consulting" },
  { cls: "freelance", re: /\b(?:small|one[- ]time|one[- ]off|short|quick|side|personal|weekend|paid)\b[^.\n]{0,20}\b(?:project|task|gig)\b/i, what: "a small project" },
];
/** In a title these words are the job's terms or its name. */
const IN_TITLE: Sign[] = [
  SIGNS[0],
  SIGNS[1],
  SIGNS[2],
  SIGNS[3],
  { cls: "freelance", re: /\bfreelanc(?:e|er|ers|ing)\b/i, what: "freelance" },
  { cls: "fixed_term", re: /\b(?:fixed[- ]term|temporary|temp|seasonal|ftc|(?:maternity|parental)(?: leave)? cover)\b/i, what: "a fixed term" },
  { cls: "contract", re: /\b(?:contract(?:or|ors)?|c2c|corp[- ]to[- ]corp|1099|interim)\b/i, what: "contract" },
  PART_TIME,
  { cls: "consulting", re: /\b(?:consultant|consulting|fractional|advis[eo]r)\b/i, what: "consulting" },
];

const PERMANENT = /(?<!\b(?:become|becoming|to|into|go|a|justify a|not a) )\bpermanent(?:ly)?\b(?! (?:resid|make|marker|record|offer|hr|leader))|\ba permanent (?:position|role|job|contract|post)\b|\bregular employee\b|\bfull[- ]time[ ,]+(?:permanent|role|position|job|employees?|employment|staff|hire|opportunity|member|team|salaried|W-?2)\b|\b(?:join|work with|hire|hiring|as|is) (?:us |you |a |an |this |our )*full[- ]time\b|\bsalaried\b|\bdirect hire\b/i;
const EITHER_KIND = /\b(?:permanent|perm|full[- ]time|employee|employment)\b[^.\n]{0,14}(?:\bor\b|\/)[^.\n]{0,14}\b(?:contract(?:or)?|freelance(?:r)?|b2b|ftc)\b|\b(?:permanent|employees?)\b[^.\n]{0,20}\band\b[^.\n]{0,20}\b(?:contractors?|freelancers?)\b[^.\n]{0,15}\b(?:both|alike|welcome|considered)\b|\b(?:contract(?:or)?|freelance(?:r)?|b2b)\b[^.\n]{0,14}(?:\bor\b|\/)[^.\n]{0,14}\b(?:permanent|perm|full[- ]time employee|employment|employee)\b/i;
const BENEFITS = /\b401 ?\(?k\)?\b|\b(?:health|dental|medical) (?:insurance|cover|benefits)\b|\bpaid (?:time off|vacation|holidays?|leave|parental)\b|\bpension\b|\bpto\b|\bstock options?\b|\bequity\b|\b(?:annual|yearly) (?:bonus|salary|leave)\b|\bprovident fund\b|\bgratuity\b|\bdays(?:'|’)? (?:of )?(?:annual |paid )?(?:holiday|vacation|leave)\b|\b13th[- ]month\b/i;

const WORK_WORDS = "(?:work|clients?|projects?|gigs?|opportunit(?:y|ies)|roles?|contracts?|commissions?|jobs?|positions?|collaborations?|side projects?)";
const KINDLY = "(?:one|two|three|four|five|\\d{1,2}|new|more|remote|freelance|part[- ]time|full[- ]time|additional|long[- ]term|short[- ]term|interesting|paid|exciting|contract|consulting|permanent|an?|my|next|some|any|other|small|design|development|writing|a few|the right|great|good|fresh|steady|regular|extra|ongoing|selected|select)";
/** Someone offering their own services, a course, or a question: not work on offer. */
const OFFERS_SELF: RegExp[] = [
  /^\W*(?:\[?for hire\]?|seeking work|available (?:for|immediately|from|now)|open (?:to|for) (?:work|commissions|new|projects|freelance)|hire me|need (?:a|an) \w+(?: \w+){0,3}\?\s*(?:i|we)\b)/i,
  new RegExp(`\\bI(?:'m|’m| am)\\b[^.!?\\n]{0,110}\\b(?:looking for|seeking|open to|available for|taking on|accepting|searching for)(?: ${KINDLY}){0,5} ${WORK_WORDS}\\b`, "i"),
  new RegExp(`(?:^|[.!?\\n]\\s*)(?:currently |now |always |actively )?(?:looking for|seeking|open to|available for|taking on|accepting)(?: ${KINDLY}){0,5} (?:clients?|commissions?|gigs?|work)\\b(?![^.\\n]{0,40}\\b(?:manager|developer|designer|writer|support|success))`, "i"),
  /\b(?:i|we) (?:currently )?(?:have|'ve got|’ve got) (?:some |limited |a few |open |free |one |two |three |\d{1,2} ){0,3}(?:capacity|availability|slots?|space|openings?|spots?) (?:again|for|in|to|from|available|next|this|open\w*)\b/i,
  // "Brand designer open for new clients in January": the first line says what somebody offers
  /^[^\n]{0,70}\b(?:open|available) (?:for|to) (?:new |more |freelance |contract |remote |paid )?(?:clients?|commissions?|gigs?|freelance work|contract work|work|collaborations?|projects)\b/i,
  new RegExp(`\\bif you(?:'re|’re| are) (?:looking for|in need of|after) (?:an? |some )?(?!new (?:challenge|role|job|career)|challenge|career|jobs?\\b|roles?\\b|opportunit|position|change|next)(?:[\\w-]+ ){0,3}(?:${DOER}|${COMPANY})\\b`, "i"),
  /\b(?:my|our) (?:services|packages|rates|prices|portfolio|past work|recent work|case studies)\b[^.\n]{0,60}\b(?:start|starts|from|include|includes|at|here|below|can be|are|on)\b/i,
  new RegExp(`\\b(?:i|we)(?:'ll|’ll| can| will|'d love to|’d love to| help| build| design| develop| create| offer| provide| specialise| specialize)\\b[^.\\n]{0,90}\\b(?:your|you|startups|founders|brands|businesses|companies|clients)\\b[\\s\\S]{0,400}\\b(?:dm|message|contact|email|write to|reach out(?: to)?|book|get in touch|let's (?:talk|chat|work)|drop) (?:me|us|a (?:free )?(?:call|quote|consultation)|for a)\\b`, "i"),
  new RegExp(`\\b(?:i|we)(?:'m|’m| am|'re|’re| are) (?:a|an|your)(?: [\\w./&+-]+){0,6} (?:${DOER}|${COMPANY}|freelancer|team|duo)\\b[\\s\\S]{0,350}\\b(?:available|hire (?:me|us)|dm (?:me|us)|message (?:me|us)|contact (?:me|us)|work with (?:me|us)|book a|my rates?|our rates?|get in touch)\\b`, "i"),
];
/** These say it even when the post also has a word an employer would use. */
const PLAIN_OFFERS = [
  ...OFFERS_SELF.slice(0, 3),
  OFFERS_SELF[4],
  /\bI['’]?m your (?:guy|girl|man|woman|person|designer|developer|editor|writer)\b|\bI['’]?m (?:now )?booking\b|\blet me (?:turn|help|build|design|edit|write|handle|take care of) (?:your|you|them|it)\b|\b(?:my )?first (?:[\w-]+ ){1,2}(?:is|are) (?:free|on me)\b|\bDM me (?:the word|for (?:a |my )?(?:quote|price|rates?|portfolio))\b/i,
  /\bwhy (?:choose|hire|work with) us\b|\bour services\s?:|\bget (?:a|your) (?:free )?(?:quote|consultation|estimate)\b|\bhire (?:our )?dedicated (?:developers|designers|teams?)\b|\brisk[- ]free trial\b|\bengagement models?\s?:/i,
];
const EVENT = /\b(?:enrol(?:l|ment)?|register (?:now|here|today|for)|sign up (?:now|today|for)|early[- ]bird|tickets?|webinar|bootcamp|masterclass|workshop|meetup|cohort|(?:live|evening|online|weekend) (?:classes|sessions)|past students|seats? (?:are |is )?(?:limited|left|available)|save (?:your|a) (?:seat|spot|place)|(?:in|\d) instal+ments|you(?:'ll|’ll| will) learn|sponsored:|course (?:starts|begins|fee)|certificate of completion|learn how to|doors open|agenda|keynote)\b/gi;
const QUESTION = /\b(?:how (?:do|did|would|much|should) (?:you|i|we|people)|what (?:is|are|do) (?:the|your|you|people)|any(?:one|body) (?:else|know|here|have|has|tried)|thoughts on|should i|is it (?:worth|normal|legal)|curious (?:how|what|if)|discussion|weekly thread|poll)\b/i;
/** Words of a client or an employer. */
const DEMAND = new RegExp(
  `\\bany(?:one|body) (?:know|recommend)s? (?:of )?(?:an? |the |some )?(?:good |great |reliable )?(?:[\\w-]+ ){0,3}(?:${DOER}|${COMPANY})\\b|(?<!\\byou )\\b(?:we(?:'re|’re| are)|is|are) (?:\\w+ )?(?:hiring|looking for|seeking|recruiting|searching for|after an?)\\b|\\b(?:needs|seeks|wants|requires?) (?:an? |some(?:one|body) |\\d+ |two |three )(?:[\\w./+-]+ ){0,4}${DOER}\\b|\\[?\\bhiring\\b\\]?|\\b(?:i|we) need (?:an? |some(?:one|body)|\\w+ ${DOER}|${DOER}|help)|(?<!\\byou(?:'re|’re| are) )\\b(?:i'm|i’m|i am|looking) (?:looking )?for (?:an? |some(?:one|body) )(?:[\\w./+-]+ ){0,4}(?:${DOER}|freelancer|contractor|agency|studio|person|partner)\\b|\\b(?:to apply|apply (?:now|here|by|with|at|via|through)|send (?:us )?(?:your|a) (?:cv|resume|résumé|portfolio|quote|rate)|join our team|responsibilities|requirements|what you(?:'ll|’ll| will) do|you(?: will|'ll|’ll) (?!learn|get to|discover|find out|receive)|the role|the successful candidate|must have|experience required|vacancy)\\b|\\b(?:wanted|needed|required)\\b`,
  "i",
);

/** Not an offer of work? Why, or null. `labelled`: its source files it as a kind of job, so its questions are the post's style. */
export function notAnOffer(title: string, text: string, labelled = false): string | null {
  const whole = `${title}\n${text}`;
  const wants = DEMAND.test(whole);
  const plainly = PLAIN_OFFERS.some((re) => re.test(whole));
  // "I'm a founder, need a developer": a client who says who they are isn't advertising themselves
  if (plainly || (!wants && OFFERS_SELF.some((re) => re.test(whole)))) return "Someone offering their own services, not looking for them.";
  const events = new Set((whole.match(EVENT) ?? []).map((x) => x.toLowerCase())).size;
  if (events >= (wants ? 4 : 2)) return "A course or an event, not work on offer.";
  if (!wants && !labelled && QUESTION.test(whole)) return "A question or a discussion, not work on offer.";
  return null;
}

/** Said outright that you'd be a contractor, so a "Full-time" label is about the hours. */
const SURELY: Sign[] = [
  SIGNS[0],
  { cls: "b2b", re: /\bb2b (?:only|contract|basis|agreement|cooperation)\b|\b(?:contract|employment|cooperation|agreement)(?: type| form)?:? ?\(?b2b\b|\bform of (?:cooperation|contract|employment):? ?\(?b2b\b/i, what: "a B2B contract" },
  { cls: "contract", re: /\bindependent contractors?\b|\bas an? contractor\b|\bc2c\b|\bcorp[- ]to[- ]corp\b|\b1099\b|\b(?:inside|outside) ir ?35\b|\b\d{1,2}\+?(?:\s?(?:-|–|to)\s?\d{1,2}\+?)?[- ]?months?[- ](?:\w+ )?contract\b|\bcontract (?:role|position|length|duration)\b|\bcontractor (?:role|position|basis|agreement)\b/i, what: "contract work" },
  { cls: "fixed_term", re: /\bfixed[- ]term\b|\b(?:maternity|parental|paternity|sick)(?: leave)?[- ](?:cover|replacement)\b|\bon (?:maternity|parental) leave\b|\btemporary (?:role|position|job|contract|employment|cover)\b/i, what: "a fixed term" },
];
/** Somebody is wanted for their advice. */
const ADVICE = /\b(?:advis(?:e|es|ing|ory|er|or)|consult(?:ant|ancy|ing)|fractional)\b/i;

const label = (s: string) => s.trim().toLowerCase();

/** General job boards whose listings are full-time unless they say otherwise (Remote OK tags the rest). */
const FULL_TIME_BY_DEFAULT = new Set(["remoteok", "boards"]);
/** On those boards only these count; "consulting" may be the company's business. */
const TEXT_KINDS = new Set<OpportunityClass>(["contract", "freelance", "part_time", "fixed_term", "b2b"]);
/** More telling than a plain "Contract" or "Freelance" label. */
const SPECIAL = new Set<OpportunityClass>(["staff_augmentation", "retainer", "agency", "b2b", "fixed_term"]);

const LABELS: [RegExp, OpportunityClass][] = [
  [/^(?:contractor|contract|independent contractor|contract to hire|1099)$/, "contract"],
  [/^freelance(?:r)?$/, "freelance"],
  [/^part[- ]?time$/, "part_time"],
  [/^(?:temporary|temp|fixed[- ]term|seasonal)$/, "fixed_term"],
  [/^b2b(?: contract)?$/, "b2b"],
  [/^(?:consulting|consultant|consultancy|fractional)$/, "consulting"],
  [/^intern(?:ship)?$/, "internship"],
  [/^(?:full[- ]?time|permanent|employee)$/, "full_time"],
];

/** The source's own label first (it's what the client chose), then the words of the post. */
export function classify(f: Pick<Found, "title" | "text" | "employment" | "tags" | "source">): Classified {
  const labelled = label(f.employment)
    .split(/\s*[,/|]\s*/)
    .map((k) => LABELS.find(([re]) => re.test(k))?.[1])
    .filter(Boolean) as OpportunityClass[];
  // what's about contracts or somebody's freelance past says nothing about this job's terms
  // …and neither does what it says it doesn't want
  const clean = (s: string) => withoutRefusals(s.replace(ABOUT_CONTRACTS, " ").replace(PAST_FREELANCE, " "));
  const title = clean(f.title);
  const text = clean(f.text);
  const whole = `${title}\n${text}`;

  const not = notAnOffer(f.title, f.text, labelled.length > 0);
  if (not) return { cls: "irrelevant", confidence: 0.8, reason: not };

  const signs = SIGNS.filter((s) => s.re.test(whole));
  const permanent = PERMANENT.test(whole);
  // a more specific kind in the post beats a plain "Contract" label (an agency project, a retainer…)
  const special = signs.find((s) => SPECIAL.has(s.cls));
  const work = labelled.find((c) => c !== "full_time" && c !== "internship");
  if (special && work && special.cls !== work) return { cls: special.cls, confidence: 0.75, reason: `The post asks for ${special.what}.` };
  if (work && /\bfractional\b/i.test(f.title)) return { cls: "consulting", confidence: 0.8, reason: "The title says fractional: a few days of somebody senior." };
  // "Part-time" says how much, the post says on what terms
  const terms = work === "part_time" ? signs.find((s) => (s.cls === "freelance" || s.cls === "contract" || s.cls === "b2b") && s !== FIXED_PRICE) : undefined;
  if (terms && !permanent) return { cls: terms.cls, confidence: 0.7, reason: `Listed as part-time, and the post asks for ${terms.what}.` };
  if (work === "contract" && /\b(?:consultant|advis[eo]r|fractional)\b/i.test(title) && /\badvis(?:e|es|ing|ory)\b/i.test(text) && ADVICE.test(text)) return { cls: "consulting", confidence: 0.7, reason: "Listed as a contract, and the post asks for advice." };
  const fullTime = labelled.includes("full_time");
  if (work) {
    // "Contract" on a post that says it's permanent, "Full-time, Contract" on one that says neither: may be either
    if (permanent && !signs.length && NO_CONTRACTORS.test(f.text)) return { cls: "full_time", confidence: 0.7, reason: `Listed as "${f.employment.trim()}", but the post says it's permanent and takes no contractors.` };
    if (permanent && !signs.length) return { cls: "uncertain", confidence: 0.4, reason: `Listed as "${f.employment.trim()}", but the post says it's permanent.` };
    if (fullTime && !signs.some((s) => s.cls === work)) return { cls: work, confidence: 0.6, reason: `The listing says "${f.employment.trim()}": it may be either.` };
    return { cls: work, confidence: 0.92, reason: `The listing says "${f.employment.trim()}".` };
  }
  if (labelled.includes("internship")) return { cls: "internship", confidence: 0.9, reason: "The listing says it's an internship." };
  const head = `${title}\n${text.slice(0, 700)}`;
  const hint = HINTS.find((h) => h.re.test(head));
  // full-time by its label (or by the board's habit): only a clear "contract", "freelance" or
  // "part-time" says otherwise; "Consultant" in a title is the role's name, not the kind of work
  if (fullTime || (!labelled.length && FULL_TIME_BY_DEFAULT.has(f.source))) {
    if (EITHER_KIND.test(whole)) return { cls: "uncertain", confidence: 0.45, reason: "Permanent or contract: the post leaves it open." };
    const sure = SURELY.find((s) => s.re.test(whole));
    if (sure && !permanent) return { cls: sure.cls, confidence: 0.75, reason: `${fullTime ? "Full-time hours, but the" : "The"} post asks for ${sure.what}.` };
    const clear = signs.find((s) => TEXT_KINDS.has(s.cls)) ?? (hint && TEXT_KINDS.has(hint.cls) && !permanent ? hint : undefined);
    // "full-time, or part-time from 25 hours": a permanent job either way
    if (permanent && (!clear || clear.cls === "part_time")) return { cls: "full_time", confidence: clear ? 0.65 : 0.9, reason: `The post describes a permanent job${clear ? ", with part-time possible" : ""}.` };
    if (clear && fullTime) return { cls: "uncertain", confidence: 0.4, reason: `Listed as full-time, but the post mentions ${clear.what}.` };
    if (clear) return { cls: clear.cls, confidence: 0.6, reason: `Listed without a tag, but the post mentions ${clear.what}.` };
    return fullTime
      ? { cls: "full_time", confidence: 0.9, reason: "The listing says full-time." }
      : { cls: "full_time", confidence: 0.6, reason: "Listed without a contract or part-time tag, so most likely full-time." };
  }
  if (/^\s*(?:\w+ )?intern(?:ship)?\b|\bintern(?:s|ship)?\s*(?:$|[-–—(,|/])/i.test(f.title) || (/\binternship\b/i.test(f.text.slice(0, 400)) && !/\b(?:previous|prior|completed|past|supervis\w*|mentor\w*)\b[^.\n]{0,40}\binternships?\b/i.test(f.text)))
    return { cls: "internship", confidence: 0.85, reason: /intern/i.test(f.title) ? "The title says internship." : "The post says it's an internship." };
  const either = /\bfull[- ]time\b[^.\n]{0,12}\b(?:or|and|\/|&)\b[^.\n]{0,12}\bpart[- ]time\b|\bpart[- ]time\b[^.\n]{0,12}\b(?:or|and|\/|&)\b[^.\n]{0,12}\bfull[- ]time\b|\bfull[- ]?\s?\/\s?part[- ]time\b/i.test(whole);
  if (EITHER_KIND.test(whole)) return { cls: "uncertain", confidence: 0.45, reason: "Permanent or contract: the post leaves it open." };
  const inTitle = IN_TITLE.find((s) => s.re.test(title));
  if (inTitle) {
    const both = either || /\bfull[- ]time\b/i.test(f.title);
    // "Consultant" is often just the job's name: another sign in the post says what it is
    if (inTitle.cls === "consulting" && !/\bfractional\b/i.test(f.title)) {
      const other = signs.find((s) => s.cls !== "consulting" && s !== PART_TIME && s !== FIXED_PRICE);
      if (other) return { cls: other.cls, confidence: 0.7, reason: `The post asks for ${other.what}.` };
      if (permanent || BENEFITS.test(whole)) return { cls: "full_time", confidence: 0.7, reason: "A consultant's job, and the post describes a permanent one." };
    }
    return { cls: inTitle.cls, confidence: both ? 0.6 : 0.85, reason: `The title says ${inTitle.what}${both ? " (and full-time: it may be either)" : ""}.` };
  }
  const said = signs[0];
  if (said) {
    if (permanent && said.cls !== "agency" && !/\bnot (?:a )?permanent\b|\b(?:to|into|become|becoming|go) permanent\b|\bperm\w* (?:possib|option|potential)/i.test(whole)) {
      if (said.cls === "part_time" && !either) return { cls: "part_time", confidence: 0.75, reason: "The post says part-time." };
      return { cls: "uncertain", confidence: 0.4, reason: `The post mentions both ${said.what} and a permanent job.` };
    }
    return { cls: said.cls, confidence: either ? 0.6 : 0.75, reason: `The post asks for ${said.what}${either ? " (or full-time)" : ""}.` };
  }
  if (permanent) return { cls: "full_time", confidence: 0.8, reason: "The post describes a permanent, full-time job." };
  if (BENEFITS.test(whole)) return { cls: "full_time", confidence: 0.6, reason: "It offers an employee's benefits, so most likely a permanent job." };
  if (hint) return { cls: hint.cls, confidence: 0.6, reason: `The post mentions ${hint.what}.` };
  return { cls: "uncertain", confidence: 0.3, reason: "Neither the listing nor the post says what kind of work it is." };
}

// ---------------------------------------------------------------- warning signs

const LINK = /https?:\/\/[^\s<>"')\]]+/gi;
/** Addresses that hide where they lead: shorteners, bare numbers, look-alike letters, and downloads of programs. */
function hiddenLink(url: string): boolean {
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase();
    return (
      /(?:^|\.)(?:bit\.ly|tinyurl\.com|t\.ly|cutt\.ly|is\.gd|v\.gd|rb\.gy|goo\.gl|shorturl\.at|ow\.ly|s\.id|tiny\.cc|rebrand\.ly|lnkd\.in|shorte\.st|adf\.ly|grabify\.link|iplogger\.org)$/.test(host) ||
      /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) ||
      host.startsWith("[") ||
      /(?:^|\.)xn--/.test(host) ||
      Boolean(u.username) ||
      /\.(?:exe|scr|msi|apk|bat|cmd|jar|vbs|iso|dmg|pkg|rar|7z|zip)$/i.test(u.pathname)
    );
  } catch {
    return true;
  }
}

/** Warning signs: these are shown, and never applied to by themselves. */
export function riskFlags(f: Pick<Found, "title" | "text"> & Partial<Pick<Found, "url" | "applyUrl">>): string[] {
  const t = `${f.title}\n${f.text}`;
  const flags: string[] = [];
  if (
    /\b(?:registration|application|training|onboarding|starter kit|processing|security|verification|admin(?:istration)?|activation|enrol+ment|membership)(?: and \w+)? fees?\b(?![^.\n]{0,20}\b(?:paid by us|covered|reimbursed|waived|no|free)\b)|\b(?:refundable|security|small|upfront|advance) deposit\b|\bpay (?:us )?(?:an? )?(?:small |one[- ]time |refundable )*(?:fee|deposit)\b|\bupfront payment (?:from|by) (?:you|the (?:candidate|freelancer|applicant))\b|\b(?:you|candidates?|applicants?|freelancers?) (?:must |will |need to |have to |should )*(?:pay|buy|purchase|transfer|send) (?:us |the |your |a |an |own )*(?:fee|deposit|starter|kit|equipment|software licen[cs]e|laptop|\$|€|£|₹)|\bupfront payment\b|\bwhich you(?:['’]ll)? pay (?:yourself|upfront|first)\b|\byou pay (?:for )?(?:it|this|the \w+(?: \w+)?) (?:yourself|upfront|in advance)\b|\b(?:gift cards?|cash (?:the|a|this) (?:cheque|check)|we(?:'ll| will) (?:mail|send) you a (?:cheque|check))\b/i.test(t) &&
    !/\bno (?:registration |application |upfront |hidden |joining )*(?:fees?|payment|deposit)\b/i.test(t)
  )
    flags.push("asks for a payment from you");
  if (/\b(?:paid|pay(?:s|ing|ment|ments|out|outs)?|salary|compensation|settle[ds]?)\b[^.\n]{0,40}\b(?:in|via|through|with|by) (?:\w+ )?(?:crypto\w*|bitcoin|usdt|usdc|btc|eth|ethereum|stablecoins?|tether)\b|\busdt\b|\b(?:crypto|bitcoin) (?:payments?|only|wallet)\b/i.test(t)) flags.push("pays in crypto");
  const links = t.match(LINK) ?? [];
  const chatOnly = links.every((l) => /(?:t\.me|telegram\.|wa\.me|whatsapp\.|signal\.me)/i.test(l)) && !/[\w.+-]+@[\w-]+\.[a-z]{2,}/i.test(t);
  if (/\b(?:telegram|whats ?app|signal|wechat|viber|line app)\b|\bt\.me\/|\bwa\.me\//i.test(t) && chatOnly) flags.push("contact only by a chat app");
  if (
    /\b(?:send|provide|share|submit|upload|need|email|give|attach|include|require[sd]?|ask(?:s|ed)? for|copy of|scan of|photo of|your)\b[^.\n]{0,45}\b(?:passport|ssn|social security|aadhaar|aadhar|pan card|national id|civil id|resident id|emirates id|iqama|id card|driver'?s licen[cs]e|bank (?:account|details|login|statement)|credit card|card details|cvv|otp)\b|\b(?:bank account (?:number|details)|social security number|aadhaar)\b/i.test(t) &&
    !/\b(?:valid|current|existing|hold(?:s|ing)?|have) (?:an? |your )?(?:eu |uk |us |british |own )?(?:passport|driver'?s licen[cs]e)\b(?![^.\n]{0,20}\bcopy\b)/i.test(t)
  )
    flags.push("asks for personal documents or bank details");
  if (
    (/[$€£]\s?\d{3,}\s*(?:\/|per|an?)\s*(?:hour|hr)\b|[$€£]\s?\d[\d,]{3,}\s*(?:\/|per|a)\s*(?:week|day)\b|\b(?:earn|make)\b[^.\n]{0,25}[$€£₹]\s?\d[\d,]{2,}/i.test(t) && /\b(?:no (?:experience|skills?|interview)|easy|simple tasks?|from home|just (?:\d+|a few) (?:minutes|hours)|like (?:and|\/) (?:subscribe|follow)|data entry|guaranteed)\b/i.test(t)) ||
    /\b(?:guaranteed (?:income|earnings|profit)|get rich|unlimited earnings?|be your own boss)\b/i.test(t)
  )
    flags.push("pay that sounds too good");
  if (/\b(?:unpaid (?:test|trial|sample|project|work)|(?:free|unpaid)[^.\n]{0,12} (?:sample|test project|trial project|mock-?ups?)|work for (?:exposure|free)|no pay(?:ment)? (?:at first|initially|for the first))\b/i.test(t) && !/\b(?:no|never|without|not) (?:any )?unpaid\b/i.test(t)) flags.push("asks for unpaid work");
  if ([...links, ...[f.url, f.applyUrl].filter((u): u is string => Boolean(u))].some(hiddenLink)) flags.push("a link that hides where it goes");
  return flags;
}

/** The same role found twice (another source, a repost): client and title, tidied. */
export function fingerprint(f: Pick<Found, "title" | "client">): string {
  const tidy = (s: string) =>
    s
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/\b(remote|contract(or)?|freelance|part[- ]time|full[- ]time|hybrid|urgent|hiring)\b/g, " ")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  return `${tidy(f.client)}|${tidy(f.title)}`;
}

/** How fresh, from when it was posted (not when it was found). */
export type Freshness = "critical" | "very_high" | "high" | "normal" | "low" | "optional" | "old" | "unknown";
export const FRESHNESS_LABEL: Record<Freshness, string> = {
  critical: "In the last 20 minutes",
  very_high: "In the last hour",
  high: "1 to 6 hours ago",
  normal: "6 to 24 hours ago",
  low: "24 to 48 hours ago",
  optional: "2 to 3 days ago",
  old: "Older than 3 days",
  unknown: "Posting time unknown",
};
/** Only the day is known: "2026-12-22", or midnight exactly, which is how some sources write a day. */
export const dayOnly = (postedAt: string | null): boolean => Boolean(postedAt && (/^\d{4}-\d\d-\d\d$/.test(postedAt) || /T00:00:00(?:\.000)?(?:Z|\+00:00)$/.test(postedAt)));

export function freshness(postedAt: string | null, at = Date.now()): Freshness {
  const t = Date.parse(postedAt ?? "");
  if (!Number.isFinite(t)) return "unknown";
  const min = Math.max(0, (at - t) / 60_000);
  if (dayOnly(postedAt) && min <= 24 * 60) return "normal"; // "just posted" needs a time
  if (min <= 20) return "critical";
  if (min <= 60) return "very_high";
  if (min <= 6 * 60) return "high";
  if (min <= 24 * 60) return "normal";
  if (min <= 48 * 60) return "low";
  if (min <= 72 * 60) return "optional";
  return "old";
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wordRes = new Map<string, RegExp>();
/** A skill as a whole word ("Go" isn't "good", "C++" and "Node.js" work). Kept: a pass asks for the same few thousands of times. */
function wordRe(w: string): RegExp {
  let re = wordRes.get(w);
  if (!re) {
    if (wordRes.size > 5000) wordRes.clear();
    wordRes.set(w, (re = new RegExp(`(^|[^a-z0-9+#.])${escape(w.toLowerCase())}($|[^a-z0-9+#])`, "i")));
  }
  return re;
}

/** How well it fits the business profile: points a person can follow, and why. */
export function fit(f: Pick<Found, "title" | "text" | "tags">, p: Pick<BusinessProfile, "skills" | "services">): { score: number | null; why: string[] } {
  const skills = [...new Set(p.skills.map((s) => s.trim()).filter((s) => s.length > 1))].slice(0, 60);
  if (!skills.length) return { score: null, why: ["Add your skills to the business profile to rank these."] };
  const title = f.title.toLowerCase();
  const tags = f.tags.join(" | ").toLowerCase();
  const text = f.text.toLowerCase();
  const inTitle = skills.filter((s) => wordRe(s).test(title));
  const inTags = skills.filter((s) => !inTitle.includes(s) && wordRe(s).test(tags));
  const inText = skills.filter((s) => !inTitle.includes(s) && !inTags.includes(s) && wordRe(s).test(text));
  const services = p.services.filter((s) => s.length > 3 && text.includes(s.toLowerCase()));
  const score = Math.min(100, Math.min(45, inTitle.length * 25) + Math.min(25, inTags.length * 10) + Math.min(25, inText.length * 6) + Math.min(10, services.length * 10));
  const why: string[] = [];
  if (inTitle.length) why.push(`${inTitle.slice(0, 4).join(", ")} in the title`);
  if (inTags.length) why.push(`${inTags.slice(0, 4).join(", ")} in its tags`);
  if (inText.length) why.push(`${inText.slice(0, 5).join(", ")} in the description`);
  if (services.length) why.push(`mentions ${services.slice(0, 2).join(", ")}`);
  if (!why.length) why.push("none of your skills are mentioned");
  return { score, why };
}
