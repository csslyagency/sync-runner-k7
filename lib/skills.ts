/**
 * What skills are called, and which ones include others. Pure: no database, no AI, so the same words
 * always mean the same skill. "React JS", "ReactJS" and "react.js" are one; Java and JavaScript are two.
 */

/** Go the language, not the verb: "Golang", among other technologies, before "developer" or "services", or "in Go". */
export const GO =
  /\b[Gg]olang\b|(?<![\w-])[Gg]o(?= (?:developer|engineer|services|microservices|backend)\b)|(?<![\w-])G[oO](?=\s?[,/)&+]|\s(?:and|or)\s[A-Z]|\s(?:programmer|code|codebase|APIs?|modules?)\b)|(?<=\b(?:in|with|using|use|uses|used|know|knows|write|writes|wrote|written|some|and|or)\s)Go\b(?!\s(?:to|ahead|back|live|on|over|through|out|up|deep|from|beyond|big|fast|further|see|get|and (?:see|get|find))\b)/;

interface Skill {
  name: string;
  /** what people call it, lower case */
  names: string[];
  /** how to find it in running text: any of these */
  find: RegExp[];
  /** what you've necessarily used when you've used this one */
  uses: string[];
  /** a line of work ("Sales"): a role called that shows it, a mention in a role's text may not */
  field: boolean;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
/** Any of these words, not inside a longer one: "java" isn't in "javascript", "c" isn't in "c++". */
const anyOf = (names: string[], flags: "iu" | "u") => new RegExp(`(?<![\\p{L}\\p{N}_+#.-])(?:${names.map(escape).join("|")})(?![\\p{L}\\p{N}_+#]|\\.\\p{L})`, flags);

/**
 * name | what it's called | what it includes. Before a name: "!" an everyday word too, so in running text
 * only its capitalised form counts (Excel, Spring, Rust); "~" only in a form's question, never looked for
 * in a text (TS is also a security clearance). "@" before the first: a line of work, not a tool.
 */
const LIST = `
JavaScript | javascript, java script, js, es6, ecmascript, vanilla js, vanilla javascript
TypeScript | typescript, type script, ~ts | JavaScript
React | react, reactjs, react js, react.js | JavaScript
React Native | react native, react-native, reactnative | React
Next.js | next.js, nextjs, next js | React
Redux | redux, redux toolkit, rtk | JavaScript
Vue | vue, vuejs, vue.js, vue js, nuxt, nuxt.js | JavaScript
Angular | angular, angularjs, angular.js, angular js | JavaScript
Svelte | svelte, sveltekit | JavaScript
jQuery | jquery | JavaScript
Node.js | node.js, nodejs, node js, node | JavaScript
Express | !express, express.js, expressjs, express js | Node.js
NestJS | nestjs, nest.js, nest js | Node.js, TypeScript
HTML | html, html5
CSS | css, css3
Tailwind CSS | tailwind, tailwind css, tailwindcss | CSS
Sass | sass, scss | CSS
Bootstrap | !bootstrap | CSS
Java | java, core java, java 8, java 11, java 17, j2ee, java ee
Spring Boot | spring boot, springboot, !spring, spring framework, spring mvc | Java
Hibernate | hibernate, jpa | Java
Kotlin | kotlin
Scala | scala
Python | python, python3, python 3
Django | django, django rest framework, drf | Python
Flask | !flask | Python
FastAPI | fastapi, fast api | Python
Pandas | pandas | Python
NumPy | numpy | Python
PyTorch | pytorch | Python
TensorFlow | tensorflow | Python
Ruby | ruby
Ruby on Rails | ruby on rails, rails, ror | Ruby
PHP | php, core php
Laravel | laravel | PHP
WordPress | wordpress, word press | PHP
C# | c#, c sharp, csharp
.NET | .net, dotnet, .net core, dot net, asp.net, asp.net core, asp.net mvc | C#
C++ | c++, cpp
Rust | !rust
Swift | !swift, swiftui
iOS development | ios, ios development, ios app development
Android development | android, android development, android app development, jetpack compose
Dart | !dart
Flutter | flutter | Dart
SQL | sql, mysql, postgresql, sql server
PostgreSQL | postgresql, postgres, psql | SQL
MySQL | mysql, my sql, mariadb | SQL
SQL Server | sql server, ms sql, mssql, microsoft sql server, t-sql | SQL
Oracle Database | oracle database, oracle db, pl/sql, plsql | SQL
SQLite | sqlite | SQL
Supabase | supabase | PostgreSQL
MongoDB | mongodb, mongo, mongo db
Redis | redis
Elasticsearch | elasticsearch, elastic search, opensearch
DynamoDB | dynamodb, dynamo db | AWS
Firebase | firebase, firestore
Prisma | prisma
GraphQL | graphql, graph ql
REST APIs | rest api, rest apis, restful api, restful apis, restful, restful services, rest services, rest api development
gRPC | grpc
Kafka | kafka, apache kafka
RabbitMQ | rabbitmq
Microservices | microservices, microservice, micro services, microservices architecture
AWS | aws, amazon web services
Google Cloud | gcp, google cloud, google cloud platform
Azure | azure, microsoft azure
Docker | docker, containerization
Kubernetes | kubernetes, k8s
Terraform | terraform
Ansible | ansible
Jenkins | jenkins
CI/CD | ci/cd, ci cd, cicd, continuous integration, github actions, gitlab ci
Linux | linux, ubuntu, unix
Git | git, github, gitlab
Vercel | vercel
Jest | !jest
Cypress | !cypress
Playwright | !playwright
Selenium | selenium
@Machine learning | machine learning, ml
@Deep learning | deep learning
NLP | nlp, natural language processing
LLMs | llm, llms, large language model, large language models, generative ai, genai, gen ai
RAG | rag, retrieval augmented generation, retrieval-augmented generation | LLMs
LangChain | langchain | LLMs
Prompt engineering | prompt engineering
OpenAI API | openai, openai api
Claude API | claude api, anthropic, anthropic api
@Data analysis | data analysis, data analytics
@Data engineering | data engineering
Spark | !spark, apache spark, pyspark
Airflow | airflow, apache airflow
Snowflake | !snowflake
Tableau | tableau
Power BI | power bi, powerbi
Excel | !excel, ms excel, microsoft excel, advanced excel
Figma | figma
Photoshop | photoshop, adobe photoshop
Illustrator | !illustrator, adobe illustrator
@UI/UX design | ui/ux, ui ux, ux design, ui design, ui/ux design, user experience design
@SEO | seo, search engine optimization, search engine optimisation
Google Analytics | google analytics, ga4
Google Ads | google ads, adwords, google adwords
Meta Ads | meta ads, facebook ads
@Content writing | content writing, copywriting
@Email marketing | email marketing
@Social media marketing | social media marketing, smm
Salesforce | salesforce, sfdc
HubSpot | hubspot
SAP | sap
Shopify | shopify
Stripe | !stripe, stripe integration, stripe api
@Payments | payment integration, payment gateway, payment gateways
Jira | jira
@Agile | agile, scrum, agile methodologies
@Project management | project management
@Product management | product management
@Sales | sales, b2b sales
@Customer support | customer support, customer service
@Recruitment | recruitment, recruiting, talent acquisition
@Accounting | accounting, bookkeeping
AutoCAD | autocad, auto cad
`;

/** Words that need their own rule in running text. */
const OWN: Record<string, RegExp> = {
  React: /\breact(?:\.?js)?\b(?![\s-]?native)/i,
  Java: /\b(?:core )?java(?: ?\d+| ee)?\b(?! ?script)|\bj2ee\b/i,
  "Node.js": /\bnode\.?js\b|\bnode\b(?=[\s,/)]|$)/i,
  Git: /\bgit\b/i,
  "SQL": /\bsql\b/i,
  "REST APIs": /\bREST\b(?! of)|\bRESTful\b/i,
  Vue: /\bvue(?:\.?js)?\b|\bnuxt(?:\.?js)?\b/i,
  "Machine learning": /\bmachine learning\b|\bML\b/,
  Agile: /\bagile\b|\bscrum\b/i,
  SAP: /\bSAP\b/,
};

const capital = (w: string) => w.replace(/^\p{L}/u, (c) => c.toUpperCase());
const SKILLS: Skill[] = LIST.trim()
  .split("\n")
  .map((l) => {
    const [title, called = "", uses = ""] = l.split("|").map((x) => x.trim());
    const field = title.startsWith("@");
    const name = title.replace(/^@/, "");
    const all = called.split(",").map((x) => x.trim()).filter(Boolean);
    const plain = all.filter((x) => !/^[!~]/.test(x));
    const words = all.filter((x) => x.startsWith("!")).map((x) => capital(x.slice(1)));
    const find = OWN[name] ? [OWN[name]] : [...(plain.length ? [anyOf(plain, "iu")] : []), ...(words.length ? [anyOf(words, "u")] : [])];
    return { name, names: [name.toLowerCase(), ...all.map((x) => x.replace(/^[!~]/, ""))], find, uses: uses.split(",").map((x) => x.trim()).filter(Boolean), field };
  });
/** A one-letter language: in a list of others, or "in C". Not Series C, vitamin C or C-level. */
const letter = (l: string) => new RegExp(`(?<![\\p{L}\\p{N}_+#.&'’-])${l}(?=\\s?[,/]\\s?\\p{L}|\\s(?:programming|language|code)\\b)|(?<=(?:\\b(?:in|using|with)|,)\\s)${l}(?![\\p{L}\\p{N}_+#'’&-])`, "u");
SKILLS.push(
  { name: "Go", names: ["go", "golang", "go lang", "go language"], find: [GO], uses: [], field: false },
  { name: "C", names: ["c", "c language", "embedded c"], find: [letter("C"), /\bembedded c\b(?![+#])/i], uses: [], field: false },
  { name: "R", names: ["r", "r language", "rstudio"], find: [letter("R"), /\brstudio\b/i], uses: [], field: false },
);

const byName = new Map(SKILLS.flatMap((s) => s.names.map((n) => [n, s] as const)));

/** "React JS (required)" → "react js" */
const tidy = (s: string) => s.toLowerCase().replace(/\([^)]*\)/g, " ").replace(/[?*:"“”]+/g, " ").replace(/\s+/g, " ").replace(/^[\s,;-]+|^\.(?!net)|[\s,;.-]+$/g, "").trim();

/** The skill a few words name, by its one name: "ReactJS" → "React". Unknown words come back as they are. */
export function skillCalled(words: string): string | null {
  const t = tidy(words);
  if (!t || t.length > 60) return null;
  const direct = byName.get(t) ?? byName.get(t.replace(/\s+(?:programming|language|development|developer|framework|library|technologies|technology|database|coding|scripting)$/, ""));
  return direct ? direct.name : words.replace(/\s+/g, " ").replace(/[?*:]+\s*$/, "").trim();
}

const known = (name: string) => SKILLS.find((s) => s.name === name);
/** Is it one of the skills the list knows (rather than words someone typed)? */
export const knownSkill = (name: string): boolean => Boolean(known(name));
/** "Sales", "Recruitment": naming it isn't having done it. */
export const isField = (name: string): boolean => known(name)?.field ?? false;

/** Does a text name this skill (one of the list, or any words)? */
export function namesSkill(text: string, name: string): boolean {
  return (known(name)?.find ?? [anyOf([name], "iu")]).some((re) => re.test(text));
}

/** The skills this one includes: Next.js → React → JavaScript. */
export function includes(name: string): string[] {
  const out: string[] = [];
  const queue = [...(known(name)?.uses ?? [])];
  while (queue.length) {
    const n = queue.shift()!;
    if (out.includes(n)) continue;
    out.push(n);
    queue.push(...(known(n)?.uses ?? []));
  }
  return out;
}

/** Skills that can't be used without this one: React → Next.js, React Native. */
export const builtOn = (name: string): string[] => SKILLS.filter((s) => includes(s.name).includes(name)).map((s) => s.name);

/** The skills of the list a text names, with the words it names them by, and where. */
export const skillsSaid = (text: string): { name: string; said: string; at: number }[] =>
  SKILLS.flatMap((s) => {
    const m = s.find.map((re) => re.exec(text)).find(Boolean);
    return m ? [{ name: s.name, said: m[0], at: m.index }] : [];
  });

/** Every skill of the list a text names. */
export const skillsIn = (text: string): string[] => SKILLS.filter((s) => s.find.some((re) => re.test(text))).map((s) => s.name);
