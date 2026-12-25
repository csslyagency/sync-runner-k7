import { countryName } from "../places";
import type { WorkspaceMode } from "../workspace-types";
import type { PreferenceChoices } from "@/components/PreferenceFields";
import { MATCH_MODES } from "./aim";
import { FIELDS, isField } from "./fields";
import { FIELD_CHOICES, HQ, INDUSTRY_CHOICES, LEVEL_CHOICES, RELOCATE, type OpportunityPrefs } from "./prefs";
import { PHRASES, worldSearches } from "./searches";
import type { Seeker } from "./seeker";
import { PART_IDS, PARTS, USUAL_WEIGHTS, weightsFor } from "./weights";

const list = (from: Record<string, string>) => Object.entries(from).map(([id, label]) => ({ id, label }));
const utc = (n: number) => `UTC${n < 0 ? "−" : "+"}${Math.floor(Math.abs(n))}${n % 1 ? `:${String(Math.round((Math.abs(n) % 1) * 60)).padStart(2, "0")}` : ""}`;

/** What the preferences go by now, in words, so nobody has to guess what an empty field means. */
export function inWords(me: Seeker, p: OpportunityPrefs): PreferenceChoices["read"] {
  const { aim, where } = me;
  const fields = aim.fields.filter(isField).map((f) => FIELDS[f]);
  const from = aim.from === "chosen" ? "" : aim.from === "titles" ? ", from what you look for" : ", from your profile";
  const home = where.home.slice(0, 3).map(countryName).join(", ");
  return {
    field: aim.from === "usual" ? "You haven't said what you do, so ColdDoor looks for software work only. Pick another field, or some titles above, to change that." : `Read as: ${fields.join(", ")}${from}.`,
    home: home ? (p.home ? `Read as: ${home}.` : `Read as: ${home}, from your profile.`) : "Not known yet, so ColdDoor can't tell which listings are open to you.",
    zone: where.offset === null ? "Pick one from the list, like Asia/Kolkata. Your country has several, or isn't known." : p.zone ? `${utc(where.offset)} now.` : `Read as: ${utc(where.offset)}, from your country.`,
    years: "",
  };
}

export function preferenceChoices(me: Seeker, p: OpportunityPrefs, mode: WorkspaceMode | null): PreferenceChoices {
  return {
    fields: FIELD_CHOICES,
    modes: Object.entries(MATCH_MODES).map(([id, m]) => ({ id, ...m })),
    levels: LEVEL_CHOICES,
    industries: INDUSTRY_CHOICES,
    hq: list(HQ),
    relocate: list(RELOCATE),
    zones: Intl.supportedValuesOf("timeZone"),
    parts: PART_IDS.map((id) => ({ id, ...PARTS[id] })),
    usual: USUAL_WEIGHTS[weightsFor(mode)],
    phrases: PHRASES[mode ?? "jobs"],
    searches: worldSearches({ kind: mode ?? "jobs", roles: me.aim.titles, projects: me.aim.projects, home: me.where.home, hq: me.countries, own: [] }, 3),
    read: inWords(me, p),
  };
}
