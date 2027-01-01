/**
 * What profession a listing is for. Read from its title first (what somebody would be: "Assessment
 * Item Writer" is a writer, whatever it writes about), then from its source's category, and only
 * when those don't settle it from what the post says the work is. Words and rules only: the same post
 * always gets the same answer, nothing leaves the server, and "it doesn't say" is an answer of its own.
 *
 * Whose profession it is isn't decided here: which of these fields is yours comes from your own
 * preferences, software work until you say otherwise (lib/relevance/aim.ts). Browser-safe.
 */

export const FIELDS = {
  software: "Software and AI engineering",
  data: "Data and analytics",
  it: "IT and networks",
  design: "Design",
  product: "Product and project management",
  writing: "Writing and editing",
  languages: "Translation and languages",
  ai_training: "AI training and data labelling",
  teaching: "Teaching and training",
  marketing: "Marketing and communications",
  sales: "Sales and business development",
  support: "Customer support",
  admin: "Office and admin",
  finance: "Finance and accounting",
  legal: "Legal",
  people: "Recruiting and HR",
  health: "Healthcare",
  science: "Science and research",
  engineering: "Mechanical, civil and electrical engineering",
  media: "Video, audio and performing",
  operations: "Operations and consulting",
  care: "Social and community work",
  trades: "Trades, retail and hospitality",
} as const;
export type Field = keyof typeof FIELDS;
export const isField = (x: unknown): x is Field => typeof x === "string" && Object.hasOwn(FIELDS, x);

/** Corners of software work: close enough to be one profession, far enough apart to want only some. */
export const AREAS = {
  general: "software",
  fullstack: "full stack",
  frontend: "frontend",
  backend: "backend",
  ai: "AI",
  platform: "platform and infrastructure",
  solutions: "customer-facing engineering",
  web: "websites and online shops",
  mobile: "mobile apps",
  devops: "DevOps and reliability",
  data_eng: "data engineering",
  qa: "testing",
  security: "security",
  embedded: "embedded and robotics",
  game: "games",
  enterprise: "business systems (SAP, Salesforce…)",
  blockchain: "blockchain",
  lead: "engineering management",
} as const;
export type Area = keyof typeof AREAS;
export const isArea = (x: unknown): x is Area => typeof x === "string" && Object.hasOwn(AREAS, x);

/** Fields next to each other: what "broad" matching also looks at. */
export const NEAR: Record<Field, Field[]> = {
  software: ["data", "it", "product", "design"],
  data: ["software", "science", "finance"],
  it: ["software", "support"],
  design: ["media", "marketing", "software"],
  product: ["operations", "software", "data"],
  writing: ["marketing", "languages", "media"],
  languages: ["writing", "teaching", "ai_training"],
  ai_training: ["languages", "writing", "data"],
  teaching: ["writing", "languages", "care"],
  marketing: ["writing", "design", "sales", "media"],
  sales: ["marketing", "support", "operations"],
  support: ["sales", "admin", "it"],
  admin: ["support", "operations", "people"],
  finance: ["operations", "legal", "data", "admin"],
  legal: ["finance", "operations"],
  people: ["admin", "operations"],
  health: ["care", "science"],
  science: ["data", "health", "engineering", "teaching"],
  engineering: ["science", "trades", "product"],
  media: ["design", "marketing", "writing"],
  operations: ["product", "admin", "finance", "sales"],
  care: ["health", "teaching"],
  trades: ["engineering", "operations"],
};

export interface Role {
  field: Field;
  /** for software work: which corners of it; empty for the other fields */
  areas: Area[];
}
export interface Work extends Role {
  /** every role a post names, when it names several ("Backend engineer, Designer") */
  roles: Role[];
  /** how sure the rules are, 0 to 1 */
  sure: number;
  /** the words that say so, as they stand in the listing */
  said: string;
  by: "title" | "category" | "text" | "ai" | "nothing";
  /** the paid task is to teach or grade an AI (rate its answers, write its test questions), whoever it's for */
  training: boolean;
  /** how many different things in the post only somebody who builds software would be told */
  builds: number;
  /** the post says too little to tell from what it doesn't say */
  thin: boolean;
}

// ---------------------------------------------------------------- the words of a title

const L = "a-z0-9+#.";
/** Any of these words or phrases, whole, in lower-case text. */
const any = (words: string) => new RegExp(`(?<![${L}])(?:${words})(?![a-z0-9+#])`, "i");

/** Someone who builds: what they build is said by the words around it. */
const BUILDER = any("engineers?|engineering|eng|developers?|devs?|programmers?|programming|coders?|coding|swe|sde ?[1-3i]*|sdet|architects?|hackers?|technologists?|mts|member of (?:the )?technical staff|software development|web development|app development|desenvolvedor\\w*|programador\\w*|desarrollador\\w*|\\w*entwickler\\w*|d[ée]veloppeu\\w+|ing[ée]nieure? (?:logiciels?|d[ée]veloppement|back[- ]?end|front[- ]?end|full[- ]?stack|informatique)|ingenier[oa] de software|engenheir\\w+ de software");
/** Words that name a corner of software work, so they do for a role by themselves ("Backend, ML and DevOps"). */
const SOFTWARE_WORDS = any("full[- ]?stack|front[- ]?end|back[- ]?end|devops|sre|mlops|infra|fde|machine learning|ml(?:[/ ]ai)?|ai/ml|llms?|founding engineer|web dev|cto|technical (?:co-?)?founder|(?:tech|technical|development|engineering) leads?|(?:qa|software|app|web|game|automation|manual|software qa) testers?|shopify|wordpress|webflow|woocommerce|magento");

/** Titles that say a profession by themselves, most telling first. The first that fits decides. */
const SAID: [Field, RegExp][] = [
  // …ones with a builder's word in them that aren't builders
  ["data", any("(?:statistical|biostatistical|sas|clinical sas|clinical statistical) programm(?:ers?|ing)")],
  ["health", any("(?:medical|clinical|inpatient|outpatient|hospital|hcc|icd|risk adjustment|certified) (?:coders?|coding)|(?:obstetrics|emergency department|radiology|surgery|surgical|pathology|anesthesia|pro-?fee|drg|hospital|inpatient|outpatient)(?: [\\w-]+){0,2} (?:coders?|coding)|coding (?:auditor|compliance)")],
  ["teaching", any("(?:curriculum|training|course|e-?learning|learning|program(?:me)?) developers?|instructional design\\w*|learning (?:experience )?design\\w*")],
  ["writing", any("(?:content|item|assessment|test(?: item)?|question|story|narrative) (?:developers?|writers?|editors?)")],
  ["sales", any("business develop\\w*|sales develop(?:ment|ers?)|sales (?:engineer\\w*|architect\\w*)|pre-?sales(?: \\w+){0,2}|value engineer\\w*|(?:solutions?|presales) consult\\w*|(?:strategic )?partnerships?|corporate partnerships?")],
  ["finance", any("corporate development|real estate develop\\w*|property develop\\w*|land develop\\w*|revenue account\\w*|(?:financial|fund|cost|project) account\\w*|quantity surveyors?")],
  ["people", any("(?:people|talent|organi[sz]ational|leadership|workforce) (?:development|operations|partners?|acquisition|management)|technical (?:recruiters?|sourcers?)|interview engineers?|(?:technical |engineering )?interviewers?")],
  ["marketing", any("growth hack\\w*|marketing (?:automation|operations|technology) (?:engineers?|developers?|specialists?)|(?:technical )?seo (?:engineers?|developers?)")],
  ["support", any("customer (?:success|support|care|experience)(?: \\w+)? (?:engineers?|architects?)")],
  ["media", any("(?:audio|sound|recording|mixing|mastering|broadcast|lighting) (?:engineers?|engineering)")],
  ["it", any("data cent(?:er|re)s?(?: \\w+){0,3}")],
  ["admin", any("data[- ]entry(?: \\w+)?|virtual assistants?|(?:executive|personal|administrative|office|admin|legal|medical|merchandising) assistants?|receptionists?|secretar(?:y|ies)|office managers?|clerks?|typists?")],
  ["ai_training", any("(?:data|image|video|audio|text|content|nutrition(?: & dietary habits)?)? ?(?:annotat(?:ors?|ion|ing)|label(?:l)?(?:ers?|ing))|(?:ads?|search|quality|translation quality|personal account|account|web|content) raters?|raters?|ai (?:trainers?|training|tutors?|raters?|evaluators?|evaluation|reviewers?|adjudicators?)|(?:model|agent|llm|prompt|response)s? (?:evaluat(?:ors?|ion)|trainers?|raters?)|rlhf|transcri(?:bers?|ptionists?|ption)|(?:language|project) contributors?|language evaluators?|content (?:moderat(?:ors?|ion)|reviewers?)|(?:language |audio )?moderators?|(?:voice|audio|video|pov)(?: \\w+)? record\\w*|record(?:ing)? (?:pov|voice|video|audio)\\w*|data collect(?:ion|ors?)(?: \\w+)?|session directors?|conversation partners?|generative ai associates?|human data")],
  ["languages", any("translat(?:ors?|ion|ing)|interpret(?:ers?|ing)|linguists?|linguistics?|locali[sz]ation|language (?:specialists?|experts?|leads?|consultants?)|subtitl\\w+|sworn translat\\w+")],
  ["teaching", any("teach(?:ers?|ing)(?: \\w+)?|tutors?|tutoring|professors?|lecturers?|faculty|instructors?|educators?|curriculum|academic (?:advis\\w+|coach\\w*|coordinat\\w*)|(?:school|education|teaching) (?:\\w+ )?(?:specialists?|assistants?|fellows?|coordinators?|principal)")],
  ["media", any("video (?:editors?|producers?|graph\\w+)|videograph\\w+|photograph\\w+|film(?:maker|ing|makers)?|cinematograph\\w+|animat(?:ors?|ion)|(?:motion|vfx|3d|concept|game|storyboard|makeup) artists?|motion (?:graphics?|design\\w*)|(?:audio|sound|music|podcast|broadcast) (?:\\w+ )?(?:engineers?|producers?|production|editors?|design\\w*|professionals?)|singers?|musicians?|band members?|act(?:ors?|ress)|voice[- ](?:actors?|over|talent|artists?|acting)|composers?|dj|streamers?|influencers?|content creators?|creators?|camera operators?|producers?")],
  ["writing", any("(?:technical |content |copy ?|science |medical |grant |script |ghost ?|ux |proposal |blog |creative |freelance )?writ(?:ers?|ing)|copy ?writers?|copywriting|(?:copy|technical|managing|associate|developmental|line|news|science|medical|contributing|book)? ?editors?|proofread\\w*|journalis\\w+|reporters?|authors?|bloggers?|documentation(?: \\w+){0,2}|editorial(?: \\w+)?|poets?|novelists?|screenwrit\\w+")],
  ["legal", any("lawyers?|attorneys?|paralegals?|solicitors?|barristers?|(?:general |associate |legal |corporate |senior )*counsel|legal(?: \\w+){0,2}|\\w* ?law experts?|law(?: \\w+)?|litigat\\w+|patent (?:\\w+)?|notary|contracts? (?:managers?|administrat\\w+|specialists?|analysts?)|(?:regulatory|508) compliance|compliance (?:officers?|managers?|associates?|analysts?)")],
  ["people", any("recruit(?:ers?|ing|ment)|sourcers?|talent(?: \\w+){0,2}|hr|hrbp|human resources?|headhunt\\w+|staffing(?: \\w+)?|compensation (?:&|and) benefits|chro|people ops")],
  ["health", any("nurses?|nursing|rn|lpn|np|physicians?|doctors?|surgeons?|dentists?|dental|pharmac\\w+|therap(?:ists?|y)|psycholog\\w+|psychiatr\\w+|physiolog\\w+|physiotherap\\w+|clinic(?:al|ians?)(?: \\w+){0,2}|medical(?: \\w+)?|medicine|health ?care(?: \\w+)?|patient(?: \\w+){0,2}|caregivers?|midwi\\w+|veterinar\\w+|radiolog\\w+|patholog\\w+|cardiolog\\w+|oncolog\\w+|gynecolog\\w+|urolog\\w+|otolaryngolog\\w+|dermatolog\\w+|neurolog\\w+|pediatric\\w*|nutrition\\w*|dieti[ct]ians?|paramedics?|optomet\\w+|epidemiolog\\w+|public health|health (?:coach\\w*|informatic\\w*)|registrars?")],
  ["finance", any("account(?:ants?|ancy)|accounting(?: \\w+)?|book ?keep\\w+|audit(?:ors?|ing)?(?: \\w+){0,2}|tax(?: \\w+)?|payroll|controllers?|treasury|fp ?& ?a|financ(?:e|ial)(?: \\w+)?|cfo|credit (?:\\w+)|underwrit\\w+|actuar\\w+|invest(?:ment|ors?)(?: \\w+)?|bankers?|banking|equity research|traders?|trading(?! (?:platform|systems?|engine|software))|forex|valuation|m ?& ?a|insurance|claims|cpa|loans?|mortgage|wealth|private equity|venture capital|economists?|billing(?: \\w+)?|accounts (?:payable|receivable)|capital markets")],
  ["marketing", any("market(?:ing|ers?)(?: \\w+)?|seo|sem|ppc|paid (?:media|social|search|ads)|user acquisition|(?:social|digital|earned|performance) (?:media|marketing|strateg\\w+|ads)(?: \\w+)?|growth (?:market\\w+|managers?|hackers?|leads?|specialists?)|brand (?:managers?|strateg\\w+|ambassadors?|partnerships?)|communit(?:y|ies) (?:managers?|leads?|specialists?|marketing)|(?:pr|public relations)(?: \\w+)?|communications? (?:managers?|specialists?|officers?|directors?|leads?|professionals?|experts?)|agency communications|media (?:buyers?|planners?|strategists?|relations)|programmatic|affiliates?|evangelists?|copy strategist|performance strategists?|campaign\\w*|e-?mail market\\w+|merchandis\\w+")],
  ["engineering", any("autodesk(?: \\w+){0,3}|fusion 360(?: \\w+)?|(?:cad|cam|cad ?/ ?cam|cnc|bim|solidworks|autocad|revit|catia)(?: \\w+)?")],
  ["marketing", any("ambassadors?")],
  ["sales", any("bd(?: \\w+)?|cold[- ]?e-?mail (?:leads?|specialists?|experts?|managers?|outreach|campaigns?|setters?)|cold[- ]?call\\w*|outbound (?:sales|leads?|specialists?|managers?|reps?|representatives?)|b2b (?:sales|outbound|leads?)|sales(?: \\w+){0,2}|account (?:executives?|managers?|directors?|exec)|key accounts?|bdr|sdr|closers?|setters?|appointment set\\w+|telemarket\\w+|inside sales|lead generation|revenue (?:operations|enablement|officer|leader)|gtm|go[- ]to[- ]market|realtors?|real estate agents?")],
  ["support", any("customer (?:service|support|care|experience|operations|success|relations)(?: \\w+){0,2}|client (?:service|support|success|relations)(?: \\w+)?|(?:technical|product|application|desktop|it|l[1-3]) support(?: \\w+)?|support (?:specialists?|representatives?|agents?|associates?|analysts?|advis\\w+|engineers?|technicians?|leads?|managers?)|help ?desk|service desk|call cent(?:er|re)(?: \\w+)?|csm|technical csms?")],
  ["product", any("product (?:managers?|management|owners?|leads?|operations|ops|directors?|analysts?|strateg\\w+|people)|(?:technical |senior )?(?:project|program(?:me)?|delivery|portfolio|release|scrum|implementation|transition) (?:managers?|management|leads?|directors?|coordinators?)|pmo?|tpm|scrum masters?|agile coach\\w*|business analysts?|business analysis|chief product officer|cpo|head of product|vp,? (?:of )?product|director,? (?:of )?product")],
  ["design", any("(?:ui ?/? ?ux|ux ?/? ?ui|ux|user experience|user interface|product|graphic|visual|web|brand|interaction|service|digital|senior|lead|creative|interior|fashion|industrial|residential|landscape|presentation|packaging|logo|email|marketing)? ?designers?|ux research\\w*|user research\\w*|ux|illustrat(?:ors?|ion)|art directors?|creative directors?|graphic design|drafters?|design (?:leads?|managers?|directors?|systems? leads?)|head of design")],
  ["science", any("(?:\\w+ )?(?:biolog|chem|physic|geolog|astronom|astrophysic|mathematic|geophysic|neuroscien|genetic|microbiolog|bioinformatic|ecolog|meteorolog|sociolog|archaeolog|anthropolog|criminolog)(?:ists?|ians?|ers?|ts?|y|s|ics?|al|ical|e|istry)?(?: \\w+){0,2}|materials science|earth science|life sciences?|lab(?:oratory)? (?:technicians?|managers?|scientists?)|postdoc\\w*|(?:theoretical|experimental) \\w+|medicinal chemists?|proteomics|pharmacology")],
  ["care", any("social workers?|counsel(?:l)?ors?|case managers?|outreach(?: \\w+)?|community (?:workers?|support|programs?)|youth(?: \\w+)?|child ?care|early childhood(?: \\w+)?|crisis (?:\\w+){0,2}|volunteers?|chaplains?|pastors?|ministry|funeral|foster|respite")],
  ["trades", any("(?:hospitality|hotels?|restaurants?|tourism) (?:consult\\w*|managers?|experts?|specialists?|advis\\w+|staff|trainers?|workers?)|welders?|electricians?|plumbers?|carpenters?|mechanics?|drivers?|technicians?|installers?|warehouse|forklift|cleaners?|cleaning|housekeep\\w+|maintenance|janitors?|cooks?|chefs?|baristas?|bartenders?|servers?(?= )|wait(?:er|ress|staff)|cashiers?|store (?:associates?|managers?)|retail(?: \\w+)?|assistant managers?|security (?:guards?|officers?)|construction(?: \\w+)?|painters?|landscap\\w+|farm\\w*|machinists?|operators?|assemblers?|hairdress\\w+|beautician\\w*|flight attendants?|pilots?|weaving|firearms?(?: \\w+)?|munitions?(?: \\w+)?|personal train\\w+|fitness|sales advisors?")],
  ["operations", any("operations?(?: \\w+){0,2}|ops|logistics?|supply chain(?: \\w+)?|procurement|purchasing|buyers?|strateg(?:ist|y|ists)(?: \\w+)?|management consult\\w*|consult(?:ing|ancy)|chief of staff|general managers?|office of the ceo|governance(?: \\w+)?|risk(?: \\w+)?|policy(?: \\w+)?|trust (?:&|and) safety|quality operations(?: \\w+)?|facilities|coo|ceo|managing directors?|ocm|change management|coaches|coach")],
  ["it", any("(?:it|systems?|network|infrastructure|application (?:&|and) it|desktop|cloud) (?:administrators?|admins?|technicians?|specialists?|managers?|officers?|operations)|sys ?admins?|network (?:engineers?|architects?|operations(?: \\w+)?)|noc|it (?:manager|director|lead|consultant|officer)s?|voip")],
  ["data", any("data (?:scien(?:ce|tists?)|analy(?:sts?|tics|sis)|leads?|managers?|stewards?|governance|specialists?|strateg\\w+)|analytics(?: (?:managers?|leads?|consultants?|directors?))?|bi (?:developers?|analysts?|engineers?|consultants?)|business intelligence|power bi(?: \\w+)?|tableau(?: \\w+)?|statistic(?:ians?|s|al)(?: \\w+)?|quantitative (?:researchers?|analysts?)|quants?|insights? (?:analysts?|managers?)|reporting analysts?")],
];

/** How many of SAID, from the top, have a builder's word in them without being builders. */
const NOT_BUILDERS = 10;
/** The last word is somebody ("recruiter", "manager"), not a subject ("trading", "payroll"). */
const SOMEBODY = /(?:er|or|ist|ant|ian|ee|ive|ent|ess|yst|ead|head|rep|bdr|sdr|nurse|clerk|fellow|expert|counsel|tutor|advocate|assistant)s?$/i;

/** With "engineer" (or "design", "technician"): engineering of things you can touch. */
const TOUCHABLE = any(
  "avionics|fib(?:er|re)(?: optics?)?|procurement|purchasing|sourcing|(?<!data )warehouse|warehousing|functional safety|product (?:safety|compliance)|(?<!(?:ai|trust and|trust &|content|online) )safety|regulatory|robots?|cam|astrodynamics|payloads?|spacecraft|satellites?|roadway|stormwater|geolog\\w+|epc|aec|hse|ehs|flight|shielding|composites?|circuits?|airport|building(?= engineers?)|improvement|supply chain|mechanical|electrical|electronics?|civil|chemical|structural|hardware|manufacturing|industrial|process|materials?|petroleum|mining|coastal|mines?|nuclear|aerospace|aeronautical|avionics|automotive|marine|naval|biomedical|environmental|geotechnical|drainage|water|hydraulics?|hvac|piping|power systems?|substation|transmission|protection|controls?|instrumentation|plc|scada|packaging|tooling|welding|cnc|cad|cae|bim|pcb|rf|radar|antenna|optical|opto-?electronics?|photonics?|acoustic|analog|mixed[- ]signal|asic|rtl|vlsi|soc|chips?|semiconductor|yield|design verif\\w+|silicon|metallurg\\w+|thermal|combustion|propulsion|building services|construction|highway|traffic|railway|bridge|surveying|estimat\\w+|facilities|plant|maintenance|production(?! engineering)|quality(?! assurance)|validation|(?<!site )reliability(?= engineer\\w*$)|commissioning|energy|solar|wind|battery|agricultural|food|textile|sanitary|fire protection|safety|geospatial|geophysical|mineral|space systems?|assembly operations?|marine|building automation|building management systems?|(?<!(?:web|cloud|micro|data|platform|managed) )service(?= engineers?\\b)|in training",
);
/** …unless one of these is there too: then it's software after all ("Software reliability", "Manufacturing software engineer"). */
const SOFTWARE_SURE = any(
  "software|ui|full[- ]?stack|front[- ]?end|back[- ]?end|web|cloud|devops|site reliability(?: engineer\\w*)?|sre|platform|machine learning|ml|ai|a\\.i\\.|llms?|rag|prompts?|gen ?ai|generative|data|backend|mobile|ios|android|react(?:\\.?js)?|next\\.?js|node(?:\\.?js)?|javascript|typescript|python|java|golang|go|php|laravel|symfony|ruby|rails|django|flask|kotlin|swift|scala|rust|elixir|c\\+\\+|c#|\\.net|dotnet|angular(?:js)?|vue(?:\\.?js)?|svelte|flutter|wordpress|shopify|webflow|magento|drupal|salesforce|sap|abap|servicenow|sharepoint|dynamics|oracle|odoo|api|apis|graphql|sdk|microservices?|kubernetes|aws|azure|gcp|database|sql|saas|release|application|applications|app|apps|engineering managers?|(?:head|vp|director|leader|leadership|manager),? (?:of )?engineering|engineering (?:leads?|leaders?|leadership|directors?)|qa|automation(?= (?:engineer|developer)s?)|cyber ?security|security|blockchain|web3|solidity|unity|unreal|game|embedded|firmware|robotics|computer vision|nlp|distributed systems|founding|product|forward deployed|crm|integrations?|(?:core|founding|operating|distributed|embedded|ai|software) systems?|infrastructure|chatbots?|workflow|n8n|zapier|payments|growth|developer experience|tooling|browser|compiler|kernel|linux|delphi|cobol|mainframe|cto|tech(?:nical)? lead|tech",
);

/** Corners of software work, the telling ones first. A title can have more than one. */
const IN_AREA: [Area, RegExp][] = [
  ["enterprise", any("salesforce|sfdc|sfcc|commerce cloud|apex|sap|abap|hana|fiori|amazon connect|genesys|hubspot|quickbase|zoho|servicenow|dynamics(?: 365)?|oracle(?: \\w+){0,3}|workday|netsuite|power (?:apps|platform|automate)|sharepoint|odoo|erp|mainframe|cobol|pega|guidewire|duck creek|outsystems|mulesoft|boomi|tibco|informatica|peoplesoft|successfactors|lifeasia|life ?/? ?400|rpa|uipath|blue prism|automation anywhere|as/?400|iam|sailpoint|optimizely|appian|google workspace")],
  ["web", any("wordpress|shopify|webflow|magento|adobe commerce|woo ?commerce|squarespace|wix|drupal|cms|web ?sites?|landing pages?|online (?:shop|store)s?|e-?commerce")],
  ["blockchain", any("blockchain|solidity|web3|validators?|smart contracts?|crypto|defi|nft|ethereum|solana")],
  ["game", any("games?|gameplay|unity|unreal|godot|ar/vr|xr")],
  ["embedded", any("embedded|firmware|fpga|robotics?|iot|device drivers?|plc|drones?|autonomous vehicles?|ros")],
  ["mobile", any("mobile|ios|android|flutter|react[- ]native|swift|swiftui|jetpack compose|iphone")],
  ["qa", any("qa|quality (?:assurance|engineer\\w*)|sdet|test(?:ers?|ing)?|test automation|software test")],
  ["security", any("security|appsec|devsecops|penetration|pen ?test\\w*|red team|vulnerabilit\\w+|ctf|cyber ?security|threat|soc analyst|cryptograph\\w+")],
  ["data_eng", any("data (?:engineer\\w*|platforms?|pipelines?|infrastructure|architects?|warehouse)|etl|elt|spark|databricks|snowflake|dba|database (?:engineer\\w*|administrat\\w+|architect\\w*|developer\\w*|reliability)|analytics engineer\\w*|bi developer|big data|dbt")],
  ["devops", any("devops|sre|site reliability|cloud (?:(?:computing )?engineer\\w*|architect\\w*|infrastructure|operations|platform engineer intern|resilience)|kubernetes|release engineer\\w*|build engineer\\w*|production engineer\\w*|system administrat\\w+|mlops|aws|azure|gcp|bizdevops")],
  ["lead", any("engineering managers?|managers?,? (?:of )?(?:software )?engineering|(?:head|vp|director|senior manager|svp|chief) ?,? ?(?:of )?(?:software |ai |product |platform )?(?:engineering|technology|ai|software|r&d)|cto|chief technology officer|engineering (?:leads?|leader\\w*|director)|director,? \\w* ?engineering|development managers?|delivery head")],
  ["solutions", any("solutions? (?:engineer\\w*|architect\\w*|developer\\w*)|implementation (?:engineer\\w*|consultant\\w*|specialist\\w*)|integrations? (?:engineer\\w*|specialist\\w*)|customer engineer\\w*|field engineer\\w*|deployment engineer\\w*|services engineer\\w*|service delivery|developer (?:advocates?|relations|evangelists?)|devrel|partner engineer\\w*|professional services")],
  ["ai", any("ai|a\\.i\\.|artificial intelligence|ml|machine[- ]learning|deep learning|llms?|gen[- ]?ai|generative|nlp|computer vision|rag|agentic|(?:ai |autonomous )agents?|reinforcement learning|prompt engineer\\w*|chat ?bots?|langchain|applied scientist|gpt|voice (?:bots?|agents?)|research engineer\\w*|n8n|zapier|gpu|cuda")],
  ["fullstack", any("full[- ]?stack|mern|mean|lamp|founding|product engineer\\w*|mvp|saas|dashboards?|web ?apps?|web applications?")],
  ["frontend", any("front[- ]?end|ui|react(?:\\.?js)?(?![- ]native)|next\\.?js|vue(?:\\.?js)?|nuxt|angular(?:js)?|svelte|javascript|typescript|html5?|css3?|web (?:developers?|engineers?|development|dev)|design engineers?")],
  ["backend", any("back[- ]?end|apis?|node(?:\\.?js)?|nest\\.?js|express|golang|go(?= (?:developer|engineer|backend|software|programmer))|python|java|php|laravel|symfony|ruby|rails|django|flask|fastapi|spring(?: boot)?|\\.net|dotnet|asp\\.net|c#|scala|kotlin|elixir|erlang|rust|c\\+\\+|graphql|microservices?|server|payments?|numerical")],
  ["platform", any("platforms?|infrastructure|infra|distributed systems?|core systems?|systems? engineer\\w*|developer (?:tools|experience|productivity)|sdk|compilers?|kernel|cloud software|streaming|storage|browser|networking|performance")],
];
/** Corners that say what kind of developer it is even beside a wider word ("React Native full stack" is still mobile work). */
const NARROW = new Set<Area>(["enterprise", "web", "blockchain", "game", "embedded", "mobile", "qa", "security", "data_eng", "devops", "lead"]);
/** Theirs whatever it's written in: "SAP backend developer", "JavaScript game developer". */
const OWN_TRADE = new Set<Area>(["enterprise", "qa", "game", "embedded", "security"]);
/** …unless what comes right before the trade says otherwise: "Game backend engineer". Business systems and testing stay what they are. */
const BUILDS_FOR = /\b(?:full[- ]?stack|front[- ]?end|back[- ]?end|web) (?:software )?(?:engineers?|developers?|programmers?)\b/i;
/** …and the ones that are a specialty of their own whatever they're used for. */
const APART_BY_NAME = new Set<Area>(["enterprise", "embedded", "game", "mobile", "qa", "security", "data_eng", "devops"]);

/** "AI security engineer" is a security engineer; "Security AI engineer" an AI one: the word before the trade decides. */
const AI_ENGINEER = /\b(?:ai|a\.i\.|ml|llms?|gen ?ai|machine[- ]learning)(?:\s?\/\s?\w+)? (?:engineers?|developers?|programmers?|architects?|scientists?|specialists?)\b/i;
/** "Technical lead - Data engineer": the second part says of what. */
const LEAD_OF = /^\W*(?:(?:senior|sr\.?|principal)\s+)?(?:technical|tech|team|delivery|squad|engineering)\s+leads?\W*$/i;
/** "Cloud engineer (Trainer)": it teaches that. */
const TRAINS = /^\s*(?:(?:corporate|technical|online|freelance|part[- ]time)\s+)*(?:trainer|instructor|tutor|teacher|lecturer|faculty|coach)s?\s*$/i;

/** What a client wants built, when a title is a task and not a job ("Build a Shopify store for my bakery"). */
const TASK = /\b(?:build|building|built|develop|developing|development|create|creating|make|making|code|coding|program|implement\w*|integrat\w+|automat\w+|migrat\w+|scrap(?:e|ing)|fix|fixing|debug\w*|redesign\w*|moderni[sz]\w+|rebuild|set ?up|convert|customi[sz]\w*|need|needed|looking for|for)\b/i;
const THING = any(
  "web ?sites?|web ?apps?|web applications?|next\\.?js|react(?:\\.?js)?|laravel|django|node\\.?js|landing pages?|mobile apps?|apps?|applications?|mvps?|saas|platform|marketplace|dashboards?|admin panels?|portals?|crm|erp|chat ?bots?|ai agents?|agents?|voice (?:bots?|agents?)|apis?|api integrations?|integrations?|plugins?|extensions?|scripts?|scrapers?|automations?|workflows?|zapier|n8n|make\\.com|shopify(?: \\w+)?|wordpress(?: \\w+)?|webflow(?: \\w+)?|woocommerce|e-?commerce(?: \\w+)?|online (?:store|shop)|software|backend|frontend|prototype|database|payment gateway|stripe|rag|llm|gpt|openai|internal tools?|booking system|bots?|(?:(?:offshore|outsourced?|software|technical|tech|external) )*development (?:partners?|teams?|agenc(?:y|ies)|shops?|house)|offshore (?:teams?|developers?|partners?)|dev (?:shop|agency|partner)|(?:web|app|software) (?:(?:design|development) )?(?:agenc(?:y|ies)|studio)|software outsourcing",
);
/** A title that ends in something only software developers make. */
const PRODUCT = /\b(?:(?:web|mobile|booking|ios|android|desktop|internal|delivery|e-?commerce|saas|crypto|chat|mvp|\w+) )?(?:apps?|web ?apps?|web ?sites?|saas|mvp|dashboards?|chat ?bots?|web ?shop|online (?:shop|store)|(?:next|react|node|vue|nuxt)(?:\.?js)? (?:site|frontend|project)|landing pages?|browser extensions?|plugins?)\s*$/i;
/** The same for other work people order by the piece. */
const OTHER_TASKS: [Field, RegExp][] = [
  ["languages", /\btranslat(?:e|ing)\b|\b(?:english|german|french|spanish|arabic|hindi|japanese|chinese) (?:to|into) \w+\b/i],
  ["writing", /\b(?:write|rewrite|proofread|edit|writing)\b[^|]{0,40}\b(?:blogs?|articles?|copy|content|e-?books?|book|scripts?|resumes?|cv|essays?|newsletters?|posts?|manual|documentation)\b/i],
  ["media", /\b(?:edit|shoot|film|animate|record|mix|master|editing)\b[^|]{0,40}\b(?:videos?|reels?|podcasts?|audio|footage|shorts|song|track)\b/i],
  ["design", /\b(?:logos?|banners?|flyers?|brochures?|illustrations?|posters?|packaging|brand identity|book cover|pitch deck|infographics?|business cards?)\b/i],
  ["marketing", /\b(?:run|manage|grow)\b[^|]{0,30}\b(?:ads?|campaigns?|instagram|tiktok|social media|seo)\b/i],
];

// ---------------------------------------------------------------- a title, read

const tidy = (s: string): string =>
  ` ${s} `
    .normalize("NFKC")
    .replace(/[‐-―]/g, "-")
    .replace(/[“”„]/g, '"')
    .replace(/[’‘]/g, "'")
    .replace(/\((?:m|f|w|d|x|gn|all genders|div)(?:\s?[/|]\s?(?:m|f|w|d|x|gn|div))*\)|\b[mfw]\/[mfwd](?:\/[dx])?\b/gi, " ")
    .replace(/^\s*(?:#\d+|[A-Z]{2,8}\d{2,})\s*[-:]\s*/, " ")
    .replace(/\[[^\]]{1,20}\]/g, " ")
    .replace(/\bdev ?op'?s\b/gi, "DevOps")
    .replace(/\bresearch (?:&|and) development\b|\bR ?& ?D\b/gi, "RnD")
    // "Coordinator, School of Programming": whose it is, not what it is
    .replace(/(\S\s*[-,|·]\s*)(?:school|college|faculty|department|dept\.?|institute|academy|cent(?:er|re)) of (?:[a-z]+ ?(?:&|and)? ?){1,3}/gi, "$1 ")
    .replace(/\s+/g, " ")
    .trim();

/** Words that say when, where, how senior or on what terms, and nothing of the work. */
const TERMS =
  /\b(?:remote(?:ly)?|hybrid|on-?site|contract(?:or)?s?(?! (?:manag|admin|specialist|analyst))|freelance|part[- ]time|full[- ]time|temporary|temp|permanent|fixed[- ]term|interim|urgent(?:ly)?|hiring|wanted|needed|we're|are|is|senior|sr\.?|junior|jr\.?|mid(?:dle)?(?:[- ]level)?|intermediate|staff(?=\s+(?:\w+\s+){0,2}(?:engineer|developer|software|data|ml|ai|frontend|backend|full))|principal|lead(?=\s+(?:\w+\s+){0,2}(?:engineer|developer|software|data|ml|ai|frontend|backend|full))|entry[- ]level|experienced|fresher|graduate|intern(?:ship)?|founding(?= (?:staff|senior))|independent|professional(?!s)|expert(?=\s+(?:in|level))|global|worldwide|home ?office|work from home|wfh|student|all levels|multiple roles?|roles?:?|positions?|openings?|job|jobs|months?|\d+\s?-?\s?month)\b/gi;
const LEVELS = /\b(?:i{1,3}|iv|v|l[1-7]|[1-5])\b\s*$/i;

/** Nothing but names of languages, frameworks and tools software is built with. */
const ONLY_TOOLS =
  /^(?:(?:react(?:[ .]?js|[- ]native)?|next[ .]?js|node[ .]?js|node|nuxt(?:[ .]?js)?|vue(?:[ .]?js)?|angular(?:js)?|svelte|typescript|javascript|python|django|flask|fast ?api|golang|go|java|spring(?: boot)?|php|laravel|symfony|ruby(?: on rails)?|rails|(?:asp)?\.net(?: core)?|c#|c\+\+|rust|scala|kotlin|swift(?:ui)?|flutter|ios|android|graphql|rest apis?|ai|a\.i\.|ml|llms?|gen ?ai|rag|langchain|openai|html5?|css3?|tailwind(?: css)?|web3|solidity|webflow|n8n|supabase|firebase|postgres(?:ql)?|mongodb|aws|azure|gcp|docker|kubernetes|unity|unreal|web|apps?|api|full ?stack)(?:\s*[/,+&|]\s*|\s+(?:and|with|or)\s+|\s+|$))+$/i;

/** One role as a phrase ("senior payments engineer"): its field, and for software its corners. `around`: the rest of the title, which may narrow it. */
function phrase(raw: string, around: string): { role: Role; sure: number } | null {
  const p = raw.replace(TERMS, " ").replace(/[()"]/g, " ").replace(/\s+/g, " ").replace(LEVELS, "").trim();
  if (p.length < 2) return null;
  const builder = BUILDER.test(p);
  const names = SOFTWARE_WORDS.test(p);
  const areas = (text: string): Area[] => {
    const all = IN_AREA.filter(([, re]) => re.test(text)).map(([a]) => a);
    return all.includes("enterprise") ? all.filter((a) => a !== "platform") : all; // "Power Platform", "ServiceNow platform"
  };
  const software = (sure: number): { role: Role; sure: number } => {
    let mine = areas(p);
    // "Android developer - AI finance agent", "Platform security engineer": a corner its own name says isn't widened by what it works on
    if (mine.some((a) => APART_BY_NAME.has(a))) {
      mine = mine.filter((a) => a !== "platform" && (a !== "ai" || AI_ENGINEER.test(p)));
      const own = mine.filter((a) => OWN_TRADE.has(a));
      if (own.length && (own.some((a) => a === "enterprise" || a === "qa") || !BUILDS_FOR.test(p))) mine = mine.filter((a) => NARROW.has(a) || a === "ai");
      for (const a of areas(around)) if (!mine.includes(a) && NARROW.has(a)) mine.push(a);
      return { role: { field: "software", areas: mine }, sure };
    }
    // "Software engineer - Mobile app development", "Engineer, Infrastructure": the rest says which corner
    if (!mine.length || (mine.length === 1 && mine[0] === "solutions")) mine = [...new Set([...mine, ...areas(around)])];
    else for (const a of areas(around)) if (!mine.includes(a) && (NARROW.has(a) || a === "ai" || a === "fullstack")) mine.push(a);
    return { role: { field: "software", areas: mine.length ? mine : ["general"] }, sure };
  };
  const at = SAID.findIndex(([, re]) => re.test(p));
  const said = at < 0 ? null : SAID[at];
  if (builder) {
    const last = [...p.matchAll(new RegExp(BUILDER, "gi"))].at(-1)!;
    // "Sales engineer", "Curriculum developer", "Medical coder"; "Support engineer" looks after customers
    if (said && at < NOT_BUILDERS) return { role: { field: said[0], areas: [] }, sure: 0.9 };
    if (/\bsupport engineers?\b/i.test(p)) return { role: { field: "support", areas: [] }, sure: 0.85 };
    // "Software engineer - Production support": it keeps what's there running
    if (/\b(?:production|application|app) support\b/i.test(`${p} ${around}`)) return { role: { field: "it", areas: [] }, sure: 0.85 };
    // "Engineering recruiter", "Software sales manager": the last word says who somebody is. "Finance developer" builds.
    const who = SAID.slice(NOT_BUILDERS).map(([f, re]) => ({ f, m: [...p.matchAll(new RegExp(re, "gi"))].at(-1) })).find(({ m }) => m && m.index > last.index && SOMEBODY.test(m[0]));
    if (who && !/^engineering (?:managers?|leads?|leaders?|directors?|heads?)/i.test(p.slice(last.index))) return { role: { field: who.f, areas: [] }, sure: 0.9 };
    if (/\b(?:product|regulatory|functional|machine(?:ry)?|robot) (?:safety|compliance)\b/i.test(p) && !/\bsoftware\b/i.test(p)) return { role: { field: "engineering", areas: [] }, sure: 0.9 };
    if (TOUCHABLE.test(p) && !SOFTWARE_SURE.test(p)) return { role: { field: "engineering", areas: [] }, sure: 0.9 };
    // writing prompts isn't building: the post has to speak of the software around them
    if (/\bprompt engineer/i.test(p) && !SOFTWARE_SURE.test(p.replace(/\b(?:prompts?|gen ?ai|ai|a\.i\.|llms?|generative)\b/gi, " "))) return software(0.6);
    if (SOFTWARE_SURE.test(p)) return software(TOUCHABLE.test(p) ? 0.7 : 0.95);
    if (TOUCHABLE.test(around) && !SOFTWARE_SURE.test(around)) return { role: { field: "engineering", areas: [] }, sure: 0.7 };
    // plain "Engineer", "Developer", "Programmer": software unless the post says otherwise
    return software(/\b(?:developers?|programmers?|coders?|swe|sde)\b/i.test(p) || SOFTWARE_SURE.test(around) ? 0.85 : 0.6);
  }
  if (said) return { role: { field: said[0], areas: [] }, sure: 0.9 };
  if (names) return software(0.8);
  // "AI research scientist", "Cloud specialist", "Shopify expert": a corner of software work, by its name
  const mine = areas(p);
  if (/\b(?:scientists?|researchers?)\b/i.test(p)) return mine.length ? { role: { field: "software", areas: mine }, sure: 0.7 } : { role: { field: "science", areas: [] }, sure: 0.6 };
  if (/\b(?:experts?|specialists?|consultants?|leads?|leaders?|heads?|managers?|directors?|analysts?|advisors?|smes?|architects?|professionals?|freelancers?|people|person|wizards?|gurus?|administrators?)\b/i.test(p)) {
    if (TOUCHABLE.test(p) || /\bengineering\b/i.test(p)) return { role: { field: "engineering", areas: [] }, sure: 0.6 };
    // "AI consultant", "Platform manager" may be anything until the post speaks of building; a "Shopify expert" builds shops
    if (mine.length) return { role: { field: "software", areas: mine }, sure: mine.every((a) => a === "ai" || a === "platform" || a === "solutions") ? 0.6 : 0.7 };
  }
  // "React contractor", "Python / Django": nothing but what it's built with
  if (mine.length && ONLY_TOOLS.test(p)) return { role: { field: "software", areas: mine }, sure: /^(?:ai|ml|a\.i\.)$/i.test(p) ? 0.7 : 0.8 };
  return null;
}

/** A title of more than one role, or with its place and terms around it, taken apart. */
function titleParts(title: string): { heads: string[]; rest: string; inside: string[] } {
  const segments = title
    .replace(/\s-\s?|\s?-\s/g, " | ")
    .split(/\s*(?:[|·•;–—]|:(?=\s))\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
  const heads: string[] = [];
  const rest: string[] = [];
  for (const seg of segments) {
    // "(Frontend-focused)" narrows; it isn't a role of its own
    const inside = [...seg.matchAll(/\(([^()]*)\)/g)].map((m) => m[1]);
    rest.push(...inside);
    heads.push(seg.replace(/\([^()]*\)/g, " ").replace(/\s+/g, " ").trim());
  }
  return { heads: heads.filter(Boolean), rest: rest.join(" "), inside: rest };
}

interface Read {
  roles: { role: Role; sure: number; said: string }[];
}
const titleCache = new Map<string, Read>();
const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

function readTitle(raw: string, client = ""): Read {
  const title = tidy(raw).slice(0, 240).replace(/\bS\/4 ?HANA\b/gi, "S4HANA"); // one name, not two halves
  const key = `${title}\n${client}`;
  const had = titleCache.get(key);
  if (had) return had;
  const parts0 = titleParts(title);
  // "Acme Consulting · Backend engineer · Remote": the client's own name says nothing of the work
  const name = plain(client);
  const heads = name.length > 2 && parts0.heads.length > 1 ? parts0.heads.filter((h) => !plain(h).startsWith(name)) : parts0.heads;
  const { rest } = parts0;
  const roles: Read["roles"] = [];
  const add = (got: { role: Role; sure: number } | null, words: string) => got && roles.push({ ...got, said: words });
  for (const [i, seg] of heads.entries()) {
    // "for a hair salon", "with React": what it's for isn't who somebody is
    const [core, tail = ""] = seg.split(/\s(?=(?:for|with|at|in|to|on|using|who|from|supporting|focused on|specializing in)\s)/i, 2);
    const parts = core.split(/\s*(?:,|\/|&|\s\+\s|\band\b|\bor\b)\s*/i).map((s) => s.trim()).filter(Boolean);
    // "Software engineer, Backend engineering": the second is a team, not another role
    const person = parts.some((w) => /\b(?:engineers?|developers?|programmers?|coders?|architects?|swe|sde)\b/i.test(w));
    const somebody = (w: string) => (BUILDER.test(w) && !(person && /\b(?:engineering|development|programming|coding)$/i.test(w))) || SOMEBODY.test(w.replace(TERMS, " ").replace(LEVELS, "").trim());
    const elsewhere = [rest, ...heads.filter((_, k) => k !== i), tail].join(" ");
    const first = roles.length;
    if (LEAD_OF.test(core) && heads.slice(i + 1).some((h) => BUILDER.test(h))) continue;
    if (!parts.some(somebody)) {
      // "Research, ML, infra, ops": each word a role of its own
      for (const w of parts) add(phrase(w, elsewhere), w);
      if (roles.length === first && parts.length > 1) add(phrase(core, elsewhere), core);
    } else {
      let before: string[] = [];
      for (const [k, w] of parts.entries()) {
        if (!somebody(w)) {
          before.push(w);
          continue;
        }
        // what stands after a role and names nobody narrows it: "Software engineer, Infrastructure"
        const next = parts.findIndex((x, n) => n > k && somebody(x));
        const after = parts.slice(k + 1, next < 0 ? undefined : k + 1);
        // "Frontend, Backend and ML engineers": the words before share its trade; "DevOps" is one by itself
        const trade = w.split(" ").at(-1)!;
        for (const b of before) add(SOFTWARE_WORDS.test(b) ? phrase(b, "") : phrase(`${b} ${trade}`, ""), b);
        const got = phrase(w, [elsewhere, ...after, ...(TOUCHABLE.test(before.join(" ")) ? before : [])].join(" "));
        add(got, w);
        if (!got) for (const a of after) if (SOFTWARE_WORDS.test(a)) add(phrase(a, ""), a); // "Co-founder, CTO"
        before = [];
      }
    }
    // "Senior manager, Software engineering", "Director, Payments engineering": managing it
    if (/^\W*(?:(?:senior|sr\.?|group|associate|assistant|regional|global)\s+)*(?:managers?|directors?|heads?|vp|svp|chief)\b/i.test(core))
      for (const r of roles.slice(first)) if (r.role.field === "software" && !r.role.areas.includes("lead")) r.role = { field: "software", areas: ["lead", ...r.role.areas.filter((a) => a !== "general")] };
    // the first part of a title that names a role names the job; what follows is its team, place or terms
    if (roles.some((r) => r.sure >= 0.8) && heads.slice(i + 1).every((h) => !/,|\/|&/.test(h) || !BUILDER.test(h))) break;
  }
  // a task somebody wants done
  if (!roles.length) {
    const other = OTHER_TASKS.find(([, re]) => re.test(title));
    if (other) roles.push({ role: { field: other[0], areas: [] }, sure: 0.75, said: title.slice(0, 80) });
  }
  if (!roles.some((r) => r.sure >= 0.7) && THING.test(title) && TASK.test(title)) {
    const areas = IN_AREA.filter(([, re]) => re.test(title)).map(([a]) => a);
    roles.unshift({ role: { field: "software", areas: areas.length ? areas : /\bapps?\b/i.test(title) ? ["fullstack", "mobile"] : ["fullstack"] }, sure: 0.75, said: title.slice(0, 80) });
  }
  // "Booking app", "Next.js site for a bakery": the thing itself is what's wanted
  if (!roles.length && heads.some((h) => PRODUCT.test(h.split(/\s(?:for|with|in|to|on|using|like|similar)\s/i)[0]))) {
    const areas = IN_AREA.filter(([, re]) => re.test(title)).map(([a]) => a);
    roles.push({ role: { field: "software", areas: areas.length ? areas : ["fullstack", "web"] }, sure: 0.75, said: title.slice(0, 80) });
  }
  if (roles.some((r) => r.role.field === "software") && parts0.inside.some((x) => TRAINS.test(x))) roles.splice(0, roles.length, { role: { field: "teaching", areas: [] }, sure: 0.9, said: title.slice(0, 80) });
  const out = { roles };
  if (titleCache.size > 20_000) titleCache.clear();
  titleCache.set(key, out);
  return out;
}

// ---------------------------------------------------------------- the category its source files it under

const CATEGORIES: [RegExp, Field][] = [
  [/^(?:programming|software(?: (?:engineering|development|engineer))?|web development|coding software|coding|full stack programming|front end programming|back end programming|devops.*|engineering software)$/i, "software"],
  [/^(?:design|creative & design|ux.*|graphic design)$/i, "design"],
  [/^(?:content & editorial|content writing|copywriting|writing|editing)$/i, "writing"],
  [/^(?:languages?|translation localization|language translation localization)$/i, "languages"],
  [/^(?:data annotation|generative ai rlhf|general annotation|image video annotation|content review|audio speech|text annotation)$/i, "ai_training"],
  [/^(?:marketing(?: & sales)?|digital marketing|social media)$/i, "marketing"],
  [/^(?:sales|business development)$/i, "sales"],
  [/^(?:customer (?:support|service)(?: & success)?|technical support)$/i, "support"],
  [/^(?:finance|accounting|bookkeeping)$/i, "finance"],
  [/^(?:legal(?: & compliance)?|law)$/i, "legal"],
  [/^(?:hr & recruiting|human resources|recruiting)$/i, "people"],
  [/^(?:healthcare(?: & medical)?|medicine|medical health|nursing)$/i, "health"],
  [/^(?:product(?: & operations)?|product management|project management)$/i, "product"],
  [/^(?:data science(?: & analytics)?|data analysis|analytics)$/i, "data"],
  [/^(?:education|teaching)$/i, "teaching"],
];

// ---------------------------------------------------------------- what the post says the work is

/** Things only somebody who builds software would be told they'll do or know. */
const BUILDS =
  /\b(?:(?:write|writing|ship|shipping|review|reviewing|maintain|own|clean|production|quality|legacy) (?:\w+ )?code|codebases?|code ?reviews?|pull requests?|rest(?:ful)? apis?|graphql|microservices?|front-?end|back-?end|full-?stack|web app(?:lication)?s?|software (?:engineer\w*|develop\w*|architect\w*)|system design|unit tests?|ci\/cd|deploy(?:ing|ment)?s?|databases?|postgres(?:ql)?|mysql|mongodb|redis|docker|kubernetes|aws|gcp|azure|typescript|javascript|react(?:\.?js)?|next\.?js|node(?:\.?js)?|python|django|fastapi|golang|java\b(?!script)|kotlin|rust|ruby on rails|php|laravel|\.net|c\+\+|llms?|rag|embeddings?|vector (?:db|database|search)|open ?ai api|api integrations?|git(?:hub|lab)?|scalable|distributed systems?|technical debt|sdks?|webhooks?|serverless|terraform)\b/gi;
/** Said to somebody who leads and still writes code. */
const HANDS_ON = /\bhands-?on (?:role|position|engineer\w*|cod(?:e|ing)|technical|development)\b|\b(?:write|writing|ship|shipping) (?:\w+ ){0,2}code\b/i;
/** Who looks after software, studies it or manages it, and may never write any. */
const RUNS_IT = /\b(?:administrat\w+|analysts?|investigators?|managers?|directors?|advis[eo]rs?|consultants?|smes?|officers?|coordinators?)\b/i;
const WRITES_CODE = /\b(?:writ(?:e|ing)|ship(?:ping)?|review(?:ing)?|develop(?:ing)?|build(?:ing)?|cod(?:e|ing))\b[^.\n]{0,40}\b(?:code|software|features?|apis?|applications?|apps?|services)\b|\bcodebases?\b|\bpull requests?\b/i;
/** And the same for the other professions, a few telling words each. */
const DOES: [Field, RegExp][] = [
  ["health", /\b(?:patients?|clinical|diagnos\w+|triage|licen[sc]ed (?:nurse|physician|therapist)|medical records?|care plans?|icd-?10)\b/gi],
  ["teaching", /\b(?:students?|lesson plans?|classrooms?|curriculum|learners?|grading|syllabus)\b/gi],
  ["writing", /\b(?:proofread\w*|copy-?edit\w*|articles?|blog posts?|editorial|style guide|manuscripts?|word count|test items?|passages?)\b/gi],
  ["languages", /\b(?:translat\w+|native speakers?|fluent in|locali[sz]\w+|mother tongue|bilingual)\b/gi],
  ["finance", /\b(?:ledger|reconciliations?|invoices?|month[- ]end|gaap|ifrs|tax returns?|accounts (?:payable|receivable)|balance sheets?)\b/gi],
  ["legal", /\b(?:litigation|contracts? drafting|legal research|case law|regulatory filings?|jurisdictions?)\b/gi],
  ["marketing", /\b(?:campaigns?|seo|ad spend|social media|brand awareness|google ads|meta ads|content calendar|engagement rates?)\b/gi],
  ["sales", /\b(?:quota|cold[- ]call\w*|prospecting|sales pipeline|close deals|outbound|crm hygiene|commissions?)\b/gi],
  ["support", /\b(?:support tickets?|customer inquiries|zendesk|call volume|inbound calls|csat)\b/gi],
  ["engineering", /\b(?:cad|solidworks|autocad|machining|p&ids?|schematics?|prototyp\w+ parts|gd&t|tolerances?|load calculations?|site inspections?|pcb)\b/gi],
  ["design", /\b(?:figma|wireframes?|mock-?ups?|design systems?|typography|adobe (?:illustrator|photoshop|creative)|user flows?|branding)\b/gi],
  ["media", /\b(?:premiere pro|after effects|footage|filming|recordings?|color grading|voice-?overs?|b-?roll)\b/gi],
  ["trades", /\b(?:forklift|warehouse|heavy lifting|shifts?|hand tools|driver'?s licen[cs]e|store floor|customers in store)\b/gi],
];
/** Paid to teach or grade an AI: said in these ways, two of them, or one outright. */
const TEACHES_AI =
  /\b(?:(?:rate|rating|rank|grade|grading|review|reviewing|evaluat\w+|assess\w*|compare|critique) (?:\w+[ ,]+){0,5}(?:model|ai|ai[- ]generated|llm|chatbot|assistant)(?:'s)? (?:\w+ )?(?:responses?|outputs?|answers?|generated \w+)|(?:write|create|craft|design|author)\w* (?:\w+[ ,]+){0,4}(?:prompts?|rubrics?|tasks?|problems?|scenarios?) (?:\w+ ){0,5}(?:ai|models?|llms?|agents?|responses?)|(?:help|to) (?:\w+ )?(?:train|teach|improve|test|evaluate)\w* (?:\w+[ ,]+){0,4}(?:ai|llms?|language|foundation|generative|frontier) ?(?:models?|systems?|agents?|assistants?)?|train(?:ing|s)? (?:and (?:test|evaluat)\w* |frontier |leading |generative |advanced |cutting-edge )*(?:ai|llm|language) models?|(?:ai|llm|model) (?:training|evaluation) (?:data|project|work|tasks?|experts?|contributors?)|(?:data|image|video|text|audio) (?:annotat\w+|label\w+)|rlhf|human (?:feedback|data)|annotat(?:e|ion|ors?)\b|swe-?bench|leading (?:foundational )?ai labs?|(?:paid |per )(?:accepted |approved |completed )?task|work realistic for ai|ai trainers?)\b/gi;
const TEACHES_OUTRIGHT = /\b(?:ai trainers?|ai training (?:work|projects?|experts?|contributors?|experience is not)|(?:realistic|challenging) software[- ]engineering tasks|trains? (?:frontier |leading )*ai models|help (?:us )?train (?:an? )?(?:ai|generative)|time per task|paid per (?:\w+ )?task|training ai models|per approved task)\b/i;
/** In a title: this is that kind of task, whoever it's for. */
const TEACHES_TITLE = /\b(?:ai tasks?\b(?: (?:creation|creators?|writing|writers?|design(?:ers?)?|authors?))?|(?:task|prompt|rubric) (?:creation|creators?|authors?|authoring)|ai (?:trainers?|training|tutors?|raters?|evaluators?|evaluation|reviewers?)|(?:ai )?(?:agent|model) evaluation|(?:model|llm) training(?! (?:engineer|infrastructure|platform))|swe-?bench|must own macbook|expert, ai|annotat\w+|ai workflow testing)\b/i;

const count = (text: string, re: RegExp): number => new Set([...text.matchAll(re)].map((m) => m[0].toLowerCase())).size;

/** Are these words about that profession's work, going by the words the rules know it by? */
export const speaksOf = (words: string, field: Field): boolean =>
  (field === "software" && count(words, BUILDS) > 0) ||
  (field === "ai_training" && (count(words, TEACHES_AI) > 0 || TEACHES_OUTRIGHT.test(words))) ||
  DOES.some(([f, re]) => f === field && count(words, re) > 0) ||
  OTHER_TASKS.some(([f, re]) => f === field && re.test(words)) ||
  readTitle(words).roles.some((r) => r.role.field === field);

export interface Post {
  title: string;
  text?: string;
  tags?: string[];
  client?: string;
}

type Told = Omit<Work, "builds" | "thin">;
const NOTHING: Told = { field: "operations", areas: [], roles: [], sure: 0, said: "", by: "nothing", training: false };

/** The roles of a post that says "Engineering roles" and names them below ("Open roles: Backend engineer, Designer"). */
const NAMED_BELOW = /\b((?:(?:senior|staff|lead|principal|founding|junior|sr\.?) )?(?:(?:full[- ]?stack|front[- ]?end|back[- ]?end|software|ai|ml|ai\/ml|machine learning|applied ai|data|devops|platform|infrastructure|mobile|ios|android|product|web|security|cloud|embedded|firmware|robotics|qa|support|sales|solutions|forward deployed|mechanical|electrical|hardware|react|python|golang|node\.?js|typescript)[ /]){1,3}(?:engineers?|developers?|scientists?|designers?|managers?|architects?))\b/gi;

export function workOf(post: Post): Work {
  const text = (post.text ?? "").slice(0, 5000);
  return { ...work(post, text), builds: text ? count(text, BUILDS) : 0, thin: text.trim().length < 300 };
}

/** Seen on a real list of "software" jobs (1 January 2027). */
const PLAINLY: [Field, RegExp][] = [
  ["sales", /\bsales (?:&|and|\/|\+) (?:service|applications?|support) engineers?\b/i],
  ["engineering", /\b(?:plc|scada|hmi|dcs|hvac|cad process(?:es)?|(?:post|pre)-?silicon|energy modell?ing|electrical panels?|switchgears?)\b|\b(?:electrical|mechanical|civil|chemical|structural) engineers?\b/i],
  ["marketing", /\be-?commerce (?:specialists?|managers?|executives?|consultants?|associates?|assistants?|coordinators?|analysts?)\b/i],
  ["people", /\bworkday (?:talent|payroll|hcm|benefits|recruiting)\b/i],
  ["support", /\bservice desk\b|\b(?:booking|reservations?|call cent(?:er|re)) agents?\b/i],
  ["teaching", /\b(?:master|corporate|technical|soft skills|machine learning|ml|data|cloud) trainers?\b/i],
];
const MADE_OF_PARTS = /\b(?:avionics|physical design|(?:device|wafer|etch|litho\w*) process|process integration|memory compiler|eda infrastructure|layout engineers?)\b/i;
function work(post: Post, text: string): Told {
  const title = post.title ?? "";
  const read = readTitle(title, post.client);
  const training = TEACHES_TITLE.test(title) || TEACHES_OUTRIGHT.test(text.slice(0, 2500)) || count(text, TEACHES_AI) >= 3;
  let best = [...read.roles].sort((a, b) => b.sure - a.sure)[0];
  // "Engineering lead … this is a hands-on role": the lead still builds
  if (best?.role.areas.includes("lead") && /\bengineering leads?\b/i.test(best.said) && HANDS_ON.test(text)) best = { ...best, role: { field: "software", areas: [...best.role.areas.filter((a) => a !== "lead"), "general"] } };
  // "System/Cloud engineer": a half that may be anything isn't another role beside one of its trade that's plain
  // …and "Design engineer – CATIA V5" is one job, of parts: the first half alone would read as web pages
  const halfOf = (r: (typeof read.roles)[number]) => r !== best && r.role.field === "software" && r.sure < 0.8 && best.role.field === "engineering" && DESIGN_ENGINEER.test(r.said);
  let roles = read.roles.filter((r) => !halfOf(r)).filter((r) => r.sure >= 0.7 || best.sure < 0.9 || r.role.field !== best.role.field).map((r) => (r.said === best.said ? best.role : r.role));
  const builds = text ? count(text, BUILDS) : 0;
  // "Sr engineer – Procurement": the plain half is the same job as the one that says what it is, not software beside it
  // …while "Solution architect – Banking" says for whom
  const OWN_WORK: Field[] = ["engineering", "operations", "sales", "trades", "support"];
  if (best && OWN_WORK.includes(best.role.field) && best.sure >= 0.9 && !(builds >= 6 && WRITES_CODE.test(text)) && roles.length > 1 && /\s[-–—|:]\s?|[-–—:]\s|\(/.test(title) && !/\b(?:and|or)\b|[,/&+]/i.test(title)) {
    const plain = (r: (typeof read.roles)[number]) => r.role.field === "software" && r.sure < 0.7;
    if (read.roles.filter((r) => r.role.field === "software").every(plain)) roles = roles.filter((r) => r.field !== "software");
  }

  // "Operation & Maintenance engineer", "L1/L2 support engineer", "Architect / Civil engineer": one job of that trade. Its first
  // half alone would read as any engineer, and so as software. ("Engineers & Sales" are two jobs, and stay two.)
  if (best && roles.length > 1 && OWN_WORK.includes(best.role.field) && best.sure >= 0.85 && /\b(?:engineers?|technicians?)\b/i.test(best.said) && !(builds >= 6 && WRITES_CODE.test(text)) && read.roles.filter((r) => r.role.field === "software").every((r) => r.sure < 0.7)) roles = roles.filter((r) => r.field !== "software");

  /** the AI-training work is for people who code */
  const coder = builds >= 3 || /\b(?:cod(?:e|ing)|software|programm\w+|developers?|python|javascript|typescript|full[- ]?stack|front[- ]?end|back[- ]?end|swe)\b/i.test(title);
  const finish = (role: Role, sure: number, said: string, by: Work["by"], all: Role[] = roles.length ? roles : [role]): Told => {
    // teaching an AI to code is its own kind of work: near software for whoever codes, but nothing is built
    if (training && role.field === "software" && !reallyBuilds(title, text)) return { field: "ai_training", areas: coder ? role.areas : [], roles: [{ field: "ai_training", areas: coder ? role.areas : [] }], sure: Math.max(0.7, Math.min(sure, 0.85)), said, by, training };
    if (training && role.field !== "ai_training") return { field: "ai_training", areas: [], roles: [{ field: "ai_training", areas: [] }], sure: 0.85, said, by, training };
    return { ...role, roles: all, sure, said: said.slice(0, 90), by, training };
  };

  // chips and aircraft, in words software shares ("integration", "design", "compiler"): its own field unless the title says code
  const made = MADE_OF_PARTS.exec(title);
  if (made && !/\b(?:software|firmware|full[- ]?stack|front[- ]?end|back[- ]?end|web|cloud|developers?|programmers?|data|ai|ml)\b/i.test(title)) return finish({ field: "engineering", areas: [] }, 0.9, made[0], "title", [{ field: "engineering", areas: [] }]);

  if (/\b(?:leadership|youth) developers?\b/i.test(title)) return finish({ field: "people", areas: [] }, 0.9, title, "title", [{ field: "people", areas: [] }]);
  // words software shares with another trade, where the title as a whole leaves no doubt
  if (!/\b(?:software|firmware|full[- ]?stack|front[- ]?end|back[- ]?end|web|developers?|programmers?|python|java(?:script)?|typescript)\b/i.test(title))
    for (const [field, re] of PLAINLY) {
      const m = re.exec(title);
      if (m) return finish({ field, areas: [] }, 0.9, m[0], "title", [{ field, areas: [] }]);
    }

  // "Laravel bug fixes", "React contract role 7": nothing but software is made with these, unless it's taught or written about
  if (!best && !training && FRAMEWORK.test(title) && !ABOUT_IT.test(title)) return finish({ field: "software", areas: IN_AREA.filter(([, re]) => re.test(title)).map(([a]) => a).slice(0, 2) }, 0.7, title.slice(0, 80), "title");

  // a post that names its roles only further down
  const vague = /\b(?:engineering|multiple|several|various|open|all) (?:senior )?(?:roles?|positions?)\b|\(see post\)/i.test(title);
  if (vague || (!best && /\broles?\b|\bhiring\b/i.test(title))) {
    const named = [...new Set([...text.slice(0, 3000).matchAll(NAMED_BELOW)].map((m) => m[1].toLowerCase()))].slice(0, 12);
    const found = named.flatMap((n) => readTitle(n).roles.map((r) => ({ ...r, said: n })));
    if (found.length) {
      const soft = found.find((r) => r.role.field === "software") ?? found[0];
      return finish(soft.role, 0.75, named.slice(0, 3).join(", "), "text", found.map((r) => r.role));
    }
    if (builds >= 4) return finish({ field: "software", areas: ["general"] }, builds >= 5 ? 0.7 : 0.6, "what the post says you'd build", "text");
    return vague ? { ...NOTHING, field: "software", areas: ["general"], roles: [{ field: "software", areas: ["general"] }], sure: 0.4, said: title, training } : { ...NOTHING, training };
  }

  if (best && best.sure >= 0.8) return finish(best.role, best.sure, best.said, "title");

  // the title doesn't settle it: its source's category, then the words of the post
  const cats = (post.tags ?? []).map((t) => CATEGORIES.find(([re]) => re.test(t.trim()))?.[1]).filter((f): f is Field => Boolean(f));
  const others = DOES.map(([f, re]) => ({ f, n: text ? count(text, re) : 0 })).sort((a, b) => b.n - a.n)[0];
  if (best?.role.field === "science" && count(text, /\b(?:machine learning|deep learning|llms?|neural networks?|pytorch|transformers?|reinforcement learning)\b/gi) >= 2) return finish({ field: "software", areas: ["ai"] }, 0.7, best.said, "text");
  // "Design engineer": of web pages where the post talks like that, of parts and tools where it talks of those; else nobody can tell
  if (best && best.sure < 0.8 && DESIGN_ENGINEER.test(best.said) && best.role.field === "software" && builds < 2) {
    const parts = count(text, MAKES_PARTS);
    if (parts >= 1) return finish({ field: "engineering", areas: [] }, 0.8, best.said, "text", [{ field: "engineering", areas: [] }]);
    return finish(best.role, 0.45, best.said, "title");
  }
  if (best) {
    // "Engineer", "Product engineer": software when the post talks like it, something else when it plainly doesn't
    if (best.role.field === "software" && !training && builds < 2 && others.n >= 3) return finish({ field: others.f, areas: [] }, 0.65, best.said, "text", [{ field: others.f, areas: [] }]);
    // "Systems engineer" at a robot maker: machines, unless the post has somebody write the software
    const machines = best.role.field === "software" && !SOFTWARE_SURE.test(best.said) ? count(text, MACHINES) : 0;
    const duties = machines >= 3 ? withoutUs(text) : "";
    if (machines >= 3 && machines > count(duties, BUILDS) && !WRITES_CODE.test(duties)) return finish({ field: "engineering", areas: [] }, 0.8, best.said, "text", [{ field: "engineering", areas: [] }]);
    // "Salesforce administrator", "Security analyst", "AI implementation manager": they build only when the post says so outright
    const runs = best.role.field === "software" && RUNS_IT.test(title) && !BUILDER.test(title) && !SOFTWARE_WORDS.test(title);
    if (runs) return builds >= 6 && WRITES_CODE.test(text) ? finish(best.role, 0.8, best.said, "text") : finish(best.role, 0.55, best.said, "title");
    const agrees = best.role.field === "software" ? builds >= 2 : cats.includes(best.role.field) || others.f === best.role.field;
    return finish(best.role, agrees ? Math.max(0.8, best.sure) : best.sure, best.said, "title");
  }
  if (training) return { field: "ai_training", areas: [], roles: [{ field: "ai_training", areas: [] }], sure: 0.8, said: title.slice(0, 90), by: "text", training };
  // an unusual title ("Builder in residence") with an engineer's work under it
  const office = /\b(?:administrat\w+|coordinators?|officers?|specialists?|associates?|representatives?|agents?|managers?|assistants?|analysts?)\b/i.test(title) && !/\b(?:tech\w*|software|develop\w*|engineer\w*|platform|systems?|cloud|cyber\w*|security|data)\b/i.test(title);
  if (builds >= (office ? 9 : 5) && builds > others.n) return finish({ field: "software", areas: areasIn(text) }, 0.7, "what the post says you'd build", "text");
  if (cats.length && (cats[0] !== "software" || builds >= (office ? 6 : 2))) return finish({ field: cats[0], areas: cats[0] === "software" ? ["general"] : [] }, 0.65, `listed under ${post.tags!.find((t) => CATEGORIES.some(([re]) => re.test(t.trim())))}`, "category");
  if (others.n >= 3) return finish({ field: others.f, areas: [] }, 0.6, "what the post says you'd do", "text");
  return { ...NOTHING, training };
}

/** A post without what the company says of itself ("We build a software platform…"): what's left is the work. */
const withoutUs = (text: string): string => text.split(/(?<=[.!?])\s+|\n+/).filter((s) => !/^\W*(?:we|our|us|about us|founded|backed by)\b/i.test(s) || /\byou(?:['’]ll| will|r)?\b/i.test(s)).join("\n");
/** Said of work on machines and the places they stand in. */
const MACHINES = /\b(?:robots?|robotics?|amrs?|agvs?|mechatronics?|mechanical|electrical|electro-?mechanical|actuators?|motors?|sensors?|plcs?|scada|conveyors?|wiring|harness(?:es)?|commissioning|fmea|hazard analys[ie]s|iso 1\d{4}|iec 6\d{4}|ce marking|machinery|payloads?|autocad|solidworks|site surveys?|manufacturing|assembly line|warehouse automation|sortation|test laborator(?:y|ies)|subsystems?)\b/gi;
const DESIGN_ENGINEER = /\bdesign engineers?\b/i;
const MAKES_PARTS = /\b(?:catia|solidworks|autocad|creo|nx|unigraphics|ansys|hypermesh|gd&t|sheet metal|plastics?|casting|forging|tooling|fixtures?|jigs?|moulds?|molds?|molding|moulding|biw|automotive|aerospace|mechanical|electrical|hvac|piping|harness|pcb|vlsi|rtl|asic|fpga|substation|structural|drawings|bom|2d|3d model\w*)\b/gi;

const FRAMEWORK = /\b(?:react(?:[ .]?js|[- ]native)?|next\.?js|node\.?js|vue(?:\.?js)?|nuxt|angular|svelte|typescript|javascript|django|flask|fastapi|laravel|symfony|ruby on rails|spring boot|flutter|\.net core|graphql|wordpress|shopify|woocommerce|webflow|supabase|firebase)\b/i;
const ABOUT_IT = /\b(?:courses?|workshops?|lessons?|tutorials?|trainings?|bootcamps?|books?|e-?books?|articles?|content|blogs?|videos?|students?|class(?:es)?|meetups?|community|recruit\w*|sales|marketing|seo|design\w*)\b/i;

/** A real engineering job at an AI company also says "train models": it's told by what it's called and what you'd build. */
function reallyBuilds(title: string, text: string): boolean {
  if (TEACHES_TITLE.test(title)) return false;
  if (TEACHES_OUTRIGHT.test(text.slice(0, 2500))) return false;
  return count(text, BUILDS) >= 6 && !/\b(?:rubrics?|per (?:accepted )?task|annotat\w+)\b/i.test(text);
}

/** The corners of software work a text is mostly about (for an unusual title). */
function areasIn(text: string): Area[] {
  const hits = IN_AREA.map(([a, re]) => ({ a, n: count(text, new RegExp(re, "gi")) })).filter((x) => x.n >= 2 && !NARROW.has(x.a)).sort((a, b) => b.n - a.n);
  return hits.length ? hits.slice(0, 2).map((x) => x.a) : ["general"];
}

/** The field and corners a job title names ("React developer", "Physiotherapist"); null when it's a word nobody here knows. */
export function titleRole(title: string): Role | null {
  const best = [...readTitle(title).roles].sort((a, b) => b.sure - a.sure)[0];
  return best ? best.role : null;
}

/** "Software and AI engineering (frontend, AI)", for a card or a reason. */
export function sayWork(w: Pick<Work, "field" | "areas">): string {
  const areas = w.areas.filter((a) => a !== "general");
  if (w.field === "software") return areas.length ? `${areas.map((a) => AREAS[a]).join(", ")} work` : "software work";
  if (w.field === "ai_training" && w.areas.length) return "AI training work for people who code";
  return FIELDS[w.field].toLowerCase().replace(/\bai\b/g, "AI").replace(/\bit\b/g, "IT").replace(/\bhr\b/g, "HR");
}
