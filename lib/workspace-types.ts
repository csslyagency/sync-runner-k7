/** Workspace words and addresses shared by the server and the browser (no database code here). */

export const PROFILE_TYPES = {
  freelancer: "Individual freelancer",
  contractor: "Independent contractor",
  agency: "Software development agency",
  consulting: "Consulting business",
  team: "Development team",
  other: "Other service provider",
} as const;
export type ProfileType = keyof typeof PROFILE_TYPES;
export const isProfileType = (x: unknown): x is ProfileType => typeof x === "string" && Object.hasOwn(PROFILE_TYPES, x);

/**
 * What a workspace of client work is for:
 * - "contractor": fixed-term, B2B, part-time and consulting work, for one person;
 * - "freelance": projects, agency work and retainers, for a person or a business;
 * - "combined": both together, as every such workspace was before the two were apart. Those keep
 *   working as they are (docs/workspaces.md, "From one workspace to two").
 */
export type WorkspaceMode = "contractor" | "freelance" | "combined";
/** The two kinds of client work a record can be. */
export type Work = "contractor" | "freelance";
export const isWork = (x: unknown): x is Work => x === "contractor" || x === "freelance";

export interface ModeWords {
  /** in the menu, on buttons */
  name: string;
  /** the line above page titles */
  title: string;
  /** what it's for, in a sentence */
  about: string;
  /** what's written for one opening, one and many, and as a title */
  piece: string;
  pieces: string;
  Pieces: string;
  profile: string;
}
export const MODES: Record<WorkspaceMode, ModeWords> = {
  contractor: {
    name: "Contractor",
    title: "Contractor",
    about: "Your contract, fixed-term, part-time and consulting work, kept apart from your job search.",
    piece: "application",
    pieces: "applications",
    Pieces: "Applications",
    profile: "Contractor profile",
  },
  freelance: {
    name: "Freelance",
    title: "Freelance",
    about: "Your freelance projects, agency work and retainers, kept apart from your job search.",
    piece: "proposal",
    pieces: "proposals",
    Pieces: "Proposals",
    profile: "Business profile",
  },
  combined: {
    name: "Freelance & Contractor",
    title: "Freelance & Contractor",
    about: "Your freelance, contract, consulting and agency work, kept apart from your job search.",
    piece: "proposal",
    pieces: "proposals",
    Pieces: "Proposals",
    profile: "Business profile",
  },
};

/**
 * Which product a page belongs to. The address says it (/c Contractor, /f Freelance and the combined
 * ones, everything else Regular Jobs), so three tabs can hold three workspaces at the same time.
 * The account's own pages belong to none: they show around whichever was opened last.
 */
export type Area = "jobs" | "contractor" | "freelance" | "account";
/** The areas with workspaces of client work. */
export type WorkArea = "contractor" | "freelance";
export const BASE: Record<WorkArea, "/c" | "/f"> = { contractor: "/c", freelance: "/f" };

export function areaOfPath(path: string | null | undefined): Area {
  if (!path) return "account"; // not said: whichever was opened last
  const p = path.split(/[?#]/)[0];
  if (/^\/c(\/|$)/.test(p)) return "contractor";
  if (/^\/f(\/|$)/.test(p)) return "freelance";
  return /^\/(start|account|admin)(\/|$)/.test(p) ? "account" : "jobs";
}

type Placed = { kind: "jobs" | "freelance"; mode: WorkspaceMode | null };
export const areaOf = (w: Placed): Exclude<Area, "account"> => (w.kind === "jobs" ? "jobs" : w.mode === "contractor" ? "contractor" : "freelance");
/** Where its pages are; Regular Jobs' are at the top level. */
export const baseOf = (mode: WorkspaceMode): "/c" | "/f" => (mode === "contractor" ? "/c" : "/f");
/** Where a workspace starts. */
export const homeOf = (w: Placed): string => (w.kind === "jobs" ? "/dashboard" : baseOf(w.mode ?? "combined"));
/** Its picture in menus (components/ui.tsx, Icon). */
export const WORKSPACE_ICON = { jobs: "target", contractor: "file", freelance: "briefcase" } as const;
/** What a workspace is called in lists, beside its own name. */
export const productOf = (w: Placed): string => (w.kind === "jobs" ? "Regular Jobs" : MODES[w.mode ?? "combined"].name);
