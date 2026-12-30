import { parseJson } from "./db";
import { putSetting, setting } from "./settings";

/**
 * What forms ask about you as a person: your date of birth, gender and addresses. You type them once on
 * your Profile; the extension puts them in the boxes that ask for exactly that. They're kept apart from
 * the rest of your profile on purpose: no AI is ever given them, and no email or résumé uses them.
 */
export interface Personal {
  /** 2000-08-15 */
  date_of_birth: string;
  gender: string;
  address: string;
  state: string;
  postal_code: string;
  permanent_address: string;
}
export const PERSONAL_LABELS: Record<keyof Personal, string> = {
  date_of_birth: "Date of birth",
  gender: "Gender",
  address: "Current address",
  state: "State",
  postal_code: "PIN or postal code",
  permanent_address: "Permanent address (if it's another one)",
};
const KEY = "personal_details";
const BLANK: Personal = { date_of_birth: "", gender: "", address: "", state: "", postal_code: "", permanent_address: "" };

export function getPersonal(): Personal {
  const s = parseJson<Partial<Personal>>(setting(KEY), {});
  return Object.fromEntries(Object.keys(BLANK).map((k) => [k, typeof s[k as keyof Personal] === "string" ? s[k as keyof Personal] : ""])) as unknown as Personal;
}

/** Keeps them; returns what's wrong in words, or null. */
export function savePersonal(raw: Partial<Record<keyof Personal, string>>, now = new Date()): string | null {
  const p = Object.fromEntries(Object.keys(BLANK).map((k) => [k, String(raw[k as keyof Personal] ?? "").replace(/[ \t]+/g, " ").trim().slice(0, 300)])) as unknown as Personal;
  if (p.date_of_birth) {
    const born = /^\d{4}-\d{2}-\d{2}$/.test(p.date_of_birth) ? new Date(`${p.date_of_birth}T12:00:00Z`) : null;
    const age = born ? (now.getTime() - born.getTime()) / (365.25 * 86_400_000) : 0;
    if (!born || Number.isNaN(born.getTime()) || born.toISOString().slice(0, 10) !== p.date_of_birth || age < 14 || age > 100) return "That date of birth can't be right. Nothing was changed.";
  }
  putSetting(KEY, JSON.stringify(p));
  return null;
}
