import type { FitView } from "../relevance/fit-facts";
import { multiUser } from "../tenant";
import { companiesByKey, keysByName, type Company } from "./book";
import { SIGNAL_IDS, SIGNALS } from "./signals";

/** On a listing's card: what else its company's listings say about hiring abroad. Something to know, never a reason of its own. */
const LABEL = "Its other listings say";
const line = (c: Company | undefined): string => (c ? SIGNAL_IDS.filter((k) => c.facts.says[k]).slice(0, 3).map((k) => SIGNALS[k].label).join(", ") : "");
const withLine = (v: FitView, said: string): FitView => (said ? { ...v, facts: [...v.facts, { label: LABEL, value: said }] } : v);

export function hintsFor(keys: string[]): (key: string, v: FitView) => FitView {
  const known = multiUser() && keys.length ? companiesByKey(keys) : new Map<string, Company>();
  return (key, v) => withLine(v, line(known.get(key)));
}
/** The same for a client, whose name is all a feed gives. */
export function hintsForClients(names: string[]): (name: string, v: FitView) => FitView {
  const low = (s: string) => s.trim().toLowerCase();
  const keys = multiUser() ? keysByName([...new Set(names.map(low).filter(Boolean))]) : new Map<string, string>();
  const known = keys.size ? companiesByKey([...keys.values()]) : new Map<string, Company>();
  return (name, v) => withLine(v, line(known.get(keys.get(low(name)) ?? "")));
}
