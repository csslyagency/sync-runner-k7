import { boardPage } from "../board-page";
import { countryName, type Country } from "../places";
import type { Field } from "../relevance/fields";
import type { Seeker } from "../relevance/seeker";
import { bookSize, companiesByKey, findCompanies, HQ_CHOICES, KIND_CHOICES, PER_PAGE, tidyFilter, type BookFilter, type Company } from "./book";
import { companyNews, watchedCompanies, watchLists, type CompanyNews, type WatchList } from "./watch";

/** Everything one page of the company directory shows, for whoever looks: their countries, their field, what they watch. */
export interface CompanyPage {
  base: string;
  view: "all" | "watching";
  filter: BookFilter;
  /** the filter as it stands in the address */
  asked: Record<string, string>;
  rows: Company[];
  total: number;
  page: number;
  pages: number;
  /** companies in the directory altogether */
  size: number;
  home: Country[];
  field: Field | null;
  watched: Set<string>;
  lists: WatchList[];
  news: CompanyNews[];
  /** more countries to pick from, after the usual ones: the ones they named themselves */
  moreHq: [value: string, label: string][];
  rolesOf: (c: Pick<Company, "name">) => string;
  roleLink: (n: CompanyNews) => string;
  boardLink: (board: string | null) => string | null;
}

export function companyPage(sp: Record<string, string | undefined>, me: Seeker, at: "" | "/c" | "/f"): CompanyPage {
  const filter = tidyFilter({ q: sp.q, hq: sp.hq, takes: sp.takes, kinds: KIND_CHOICES.map(([k]) => k).filter((k) => sp[k] === "1") });
  const home = me.where.home;
  const field = me.aim.fields[0] ?? null;
  const view = sp.view === "watching" ? "watching" : "all";
  const picked = watchedCompanies();
  const watched = new Set(picked.map((c) => c.key));
  const wanted = Math.max(1, Math.min(500, Number(sp.page) || 1));
  const found = view === "watching" ? { rows: [...companiesByKey([...watched]).values()].sort((a, b) => a.name.localeCompare(b.name)), total: watched.size } : findCompanies(filter, home, field, wanted, me.mode ?? "jobs");
  const roles = (name: string) => (at ? `${at}/opportunities?age=all&q=${encodeURIComponent(name)}` : `/jobs?q=${encodeURIComponent(name)}`);
  const usual = new Set(HQ_CHOICES.map(([v]) => v));
  return {
    base: `${at}/companies`,
    view,
    filter,
    asked: { ...(filter.q ? { q: filter.q } : {}), ...(filter.hq ? { hq: filter.hq } : {}), ...(filter.takes ? {} : { takes: "all" }), ...Object.fromEntries(filter.kinds.map((k) => [k, "1"])) },
    rows: found.rows,
    total: found.total,
    page: wanted,
    pages: view === "watching" ? 1 : Math.max(1, Math.ceil(found.total / PER_PAGE)),
    size: found.total || bookSize(),
    home,
    field,
    watched,
    lists: watchLists(),
    news: companyNews(),
    moreHq: [...new Set([...me.countries, ...home, ...(/^[A-Z]{2}$/.test(filter.hq) ? [filter.hq] : [])])].filter((c) => !usual.has(c)).slice(0, 12).map((c) => [c, countryName(c)]),
    rolesOf: (c) => roles(c.name),
    roleLink: (n) => (at ? roles(n.name) : `/jobs/${n.ref_id}`),
    boardLink: (board) => {
      const [provider, ...rest] = (board ?? "").split(":");
      return rest.length ? boardPage(provider, rest.join(":")) : null;
    },
  };
}
