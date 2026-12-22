/** Workspace words shared by the server and the browser (no database code here). */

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
