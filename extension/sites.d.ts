export type SiteMode = "submit" | "fill" | "press" | "hand";
export interface SiteRule {
  /** null: not on the list (the company's own site) */
  name: string | null;
  mode: SiteMode;
  why: string;
  known: boolean;
}
export const SITES: { name: string; hosts: string[]; mode: SiteMode; why?: string }[];
export function siteFor(host: string): SiteRule;
export function siteForAll(urls: string[]): SiteRule;
export function mayDo(site: Pick<SiteRule, "mode">, how: "list" | "press" | "submit"): boolean;
