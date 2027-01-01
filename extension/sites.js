/**
 * What the extension may do on each application site, from the site's own published terms (read in
 * December 2026; what they say is in docs/extension-sites.md). One list for the extension and for
 * ColdDoor's server, which checks it again before Submit is pressed.
 *
 *   submit  filled for your list too; Submit pressed by itself only if you switched that on
 *   fill    filled for your list too; Submit is always yours
 *   press   filled only on a page you have open, when you press Fill; Submit is always yours
 *   hand    nothing is filled: your details are there to copy
 *
 * "submit" means nothing was found in the terms that speaks against it, not that the site gave its
 * permission. Where the terms are unclear, or the site says it turns down what bots send, it's "fill",
 * and so is a site nobody has read about. When terms change, change the line here.
 */

const FORBIDS = (name) => `${name}'s terms don't allow tools to use the site for you. Copy your details from here and apply yourself.`;
const CAREFUL = (name) => `${name} is an account site whose terms don't clearly allow tools, so ColdDoor stays out of it. Copy your details from here and apply yourself.`;
const YOURS = (name) => `On ${name}, check the form and press Submit yourself.`;

export const SITES = [
  // hosted application forms
  { name: "Greenhouse", hosts: ["boards.greenhouse.io", "job-boards.greenhouse.io", "boards.eu.greenhouse.io", "job-boards.eu.greenhouse.io"], mode: "submit" },
  { name: "Lever", hosts: ["lever.co"], mode: "submit" },
  { name: "Ashby", hosts: ["ashbyhq.com"], mode: "fill", why: "Ashby checks applications for bots and can turn them down: read this one through and press Submit yourself." },
  { name: "Workable", hosts: ["workable.com"], mode: "fill", why: YOURS("Workable") },
  { name: "Recruitee", hosts: ["recruitee.com"], mode: "submit" },
  { name: "SmartRecruiters", hosts: ["smartrecruiters.com"], mode: "submit" },
  { name: "Breezy", hosts: ["breezy.hr"], mode: "fill", why: YOURS("Breezy") },
  { name: "Teamtailor", hosts: ["teamtailor.com"], mode: "submit" },
  { name: "BambooHR", hosts: ["bamboohr.com"], mode: "fill", why: YOURS("BambooHR") },
  { name: "Personio", hosts: ["personio.de", "personio.com"], mode: "submit" },
  { name: "Jobvite", hosts: ["jobvite.com"], mode: "submit" },
  { name: "Pinpoint", hosts: ["pinpointhq.com"], mode: "submit" },
  { name: "JOIN", hosts: ["join.com"], mode: "submit" },
  { name: "JazzHR", hosts: ["applytojob.com"], mode: "submit" },
  { name: "Keka", hosts: ["keka.com"], mode: "submit" },
  { name: "Zoho Recruit", hosts: ["zohorecruit.com", "zohorecruit.in"], mode: "submit" },
  { name: "Comeet", hosts: ["comeet.com", "comeet.co"], mode: "fill", why: YOURS("Comeet") },
  { name: "Rippling", hosts: ["rippling.com"], mode: "press", why: YOURS("Rippling") },
  { name: "Workday", hosts: ["myworkdayjobs.com", "workday.com"], mode: "press", why: YOURS("Workday") },
  { name: "Manatal career pages", hosts: ["careers-page.com"], mode: "hand", why: FORBIDS("Manatal") },
  // sites with accounts of their own
  { name: "My Greenhouse", hosts: ["my.greenhouse.io"], mode: "hand", why: FORBIDS("My Greenhouse") },
  { name: "LinkedIn", hosts: ["linkedin.com"], mode: "hand", why: FORBIDS("LinkedIn") },
  { name: "Indeed", hosts: ["indeed.*"], mode: "hand", why: FORBIDS("Indeed") },
  { name: "Glassdoor", hosts: ["glassdoor.*"], mode: "hand", why: FORBIDS("Glassdoor") },
  { name: "SEEK", hosts: ["seek.*", "jobstreet.*", "jobsdb.*"], mode: "hand", why: FORBIDS("SEEK") },
  { name: "Upwork", hosts: ["upwork.com"], mode: "hand", why: FORBIDS("Upwork") },
  { name: "Freelancer.com", hosts: ["freelancer.*"], mode: "hand", why: FORBIDS("Freelancer.com") },
  { name: "Himalayas", hosts: ["himalayas.app"], mode: "hand", why: "Himalayas takes applications only from people signed in there, and its terms don't allow bots or browser plug-ins. Apply there yourself, with your details from here." },
  { name: "Naukri", hosts: ["naukri.com"], mode: "hand", why: CAREFUL("Naukri") },
  { name: "Foundit", hosts: ["foundit.*"], mode: "hand", why: CAREFUL("Foundit") },
  { name: "Monster", hosts: ["monster.*"], mode: "hand", why: CAREFUL("Monster") },
  { name: "Wellfound", hosts: ["wellfound.com", "angel.co"], mode: "hand", why: CAREFUL("Wellfound") },
];

const ORDER = ["submit", "fill", "press", "hand"];
const UNKNOWN = { name: null, mode: "fill", why: "This is the company's own site: check the form and press Submit yourself.", known: false };

const named = (host, pattern) => {
  const h = host.toLowerCase().replace(/\.$/, "");
  if (!pattern.endsWith(".*")) return h === pattern || h.endsWith(`.${pattern}`);
  // "indeed.*": indeed.com, in.indeed.com, indeed.co.uk; not indeed.example.com
  const name = pattern.slice(0, -2);
  return new RegExp(`(^|\\.)${name}\\.(?:[a-z]{2,3}|(?:co|com)\\.[a-z]{2})$`).test(h);
};

/** The rule for a site, by its host. */
export function siteFor(host) {
  // the longest match: my.greenhouse.io has a rule of its own
  let best = null;
  let length = 0;
  for (const s of SITES) for (const p of s.hosts) if (named(host, p) && p.length > length) [best, length] = [s, p.length];
  return best ? { name: best.name, mode: best.mode, why: best.why ?? "", known: true } : UNKNOWN;
}

/** The rule for a page and the frames in it: the strictest of the ones on the list, else the company's own site. `host`: whose rule it is. */
export function siteForAll(urls) {
  const all = urls.flatMap((u) => {
    try {
      const host = new URL(u).hostname;
      return [{ ...siteFor(host), host }];
    } catch {
      return [];
    }
  });
  const found = all.filter((s) => s.known).sort((a, b) => ORDER.indexOf(b.mode) - ORDER.indexOf(a.mode));
  return found[0] ?? all[0] ?? { ...UNKNOWN, host: "" };
}

/** May the site's form be filled this way? how: "list" (in the background), "press" (you pressed Fill), "submit" (by itself). */
export function mayDo(site, how) {
  if (site.mode === "hand") return false;
  if (how === "press") return true;
  return how === "list" ? site.mode !== "press" : site.mode === "submit";
}
