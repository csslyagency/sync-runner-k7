import fs from "node:fs";
import { SOURCES } from "../lib/freelance/sources";
import { JOB_SOURCES } from "../lib/job-sources";
import { FACTS, HIRING_SYSTEMS, nameOf, SOURCE_STATUS_LABEL, type FactsId, type SourceInfo } from "../lib/source-facts";

/** Writes docs/sources.md from the list the app itself uses: `npm run sources-doc` (tests/sources.test.ts keeps them in step). */

const every = (min?: number) => (!min ? "–" : min < 60 ? `${min} min` : min < 1440 ? `${min / 60} h` : "a day");
const day = (iso: string) => `${Number(iso.slice(8))} ${new Date(iso).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}`;
const cell = (s: string) => s.replace(/\|/g, "\\|");

export function sourcesDoc(): string {
  const by = (list: SourceInfo[]) => new Map(list.map((s) => [s.id, s]));
  const jobs = by(JOB_SOURCES);
  const work = by(SOURCES);
  const ids = (Object.keys(FACTS) as FactsId[]).filter((id) => jobs.has(id) || work.has(id));
  const status = (s?: SourceInfo) => (s ? SOURCE_STATUS_LABEL[s.status] : "–");
  const out = [
    "# Job sources: what each platform allows",
    "",
    "Written by `npm run sources-doc` from `lib/source-facts.ts`; don't edit it here. The app shows the same on *Job sources* (`/sources`, `/c/sources`, `/f/sources`).",
    "",
    "The rules it follows: official feeds and APIs only, no more often than each asks, under ColdDoor's own name (`User-Agent: ColdDoor/1.0`), with each listing's own link and its source named. A page that couldn't be read is said to be unread: silence isn't taken for permission. A program on GitHub that reads a platform is no permission to read it either.",
    "",
    "**Read automatically**: a public feed whose terms allow it. **Needs your credentials**: possible with your own key or account. **Needs their permission**: only once the platform agrees in writing. **Search links only**: ColdDoor writes the search, you open it. **Manual only**: no feed it may read; add what you find by hand (client work). **Not allowed**: their terms rule it out. A source that's failing right now says so on its page and on *Health*.",
    "",
    "## At a glance",
    "",
    "| Platform | Regular Jobs | Contractor and Freelance | Read at most every | Checked |",
    "|---|---|---|---|---|",
    ...ids.map((id) => {
      const [j, w] = [jobs.get(id), work.get(id)];
      const paces = [...new Set([j, w].filter((s) => s?.everyMinutes).map((s) => every(s!.everyMinutes)))].join(" / ") || "–";
      return `| ${cell(nameOf(id))} | ${status(j)} | ${status(w)} | ${paces} | ${FACTS[id].checked} |`;
    }),
    "",
    "## Each one",
    ...ids.flatMap((id) => {
      const f = FACTS[id];
      const [j, w] = [jobs.get(id), work.get(id)];
      return [
        "",
        `### ${nameOf(id)}`,
        "",
        ...(j ? [`- **Regular Jobs** (${status(j)}): ${j.offers}.${j.note ? ` ${j.note}` : ""}`] : []),
        ...(w ? [`- **Client work** (${status(w)}): ${w.offers}.${w.note ? ` ${w.note}` : ""}`] : []),
        `- **How:** ${f.method}`,
        `- **Access:** ${f.auth}`,
        `- **Cost:** ${f.cost}`,
        `- **Limit:** ${f.quota}`,
        `- **Keeping and showing:** ${f.keep}`,
        `- **Credit:** ${f.credit}`,
        `- **Applying:** ${f.applying}`,
        `- **Tested:** ${f.tested}`,
        `- **Read on ${day(f.checked)}:** ${f.docs.map((d) => `<${d}>`).join(", ")}`,
      ];
    }),
    "",
    "## The hiring systems behind companies' careers pages",
    "",
    "| System | What it says | Its page |",
    "|---|---|---|",
    ...HIRING_SYSTEMS.map((h) => `| ${h.name} | ${cell(h.says)} | ${h.docs ? `<${h.docs}>` : "–"} |`),
    "",
    "Any other site is opened only where its robots.txt allows the address (`lib/robots.ts`), and never when its terms are known to keep programs out (`KEEP_OUT` in `lib/http.ts`).",
    "",
    "## Looked at, and not used",
    "",
    "- **akhilsiraswal/job-monitor** (GitHub): it has no licence, so none of its code is used. ColdDoor already reads the same hiring systems.",
    "- **mindcase.co**: its list is gathered from LinkedIn, and its terms leave the platform's rules to whoever uses it.",
    "- **monid.ai**: finds people and their email addresses; it isn't a source of jobs.",
    "- **yc-oss** (GitHub): a copy of YC's directory with no licence, taken from YC's own search.",
    "- **Google News, Inc42 and Crunchbase News** (funding news): their terms keep their feeds or pages for people, not programs.",
    "",
  ];
  return out.join("\n");
}

if (process.argv[1]?.endsWith("sources-doc.ts")) {
  fs.writeFileSync("docs/sources.md", sourcesDoc());
  console.log("docs/sources.md written");
}
