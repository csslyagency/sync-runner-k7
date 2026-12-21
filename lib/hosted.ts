/** True when running on Vercel: no lasting disk, no Chrome install, functions stop after 5 minutes. */
export const isHosted = (): boolean => Boolean(process.env.VERCEL);

/** How long one background job may run on Vercel before it stops and lets you continue (seconds). */
export const HOSTED_BUDGET_S = 240;

/** The live site's address, where there's no request to read it from (alert emails, the PDF route). */
export const siteUrl = (): string => process.env.COLDDOOR_URL?.trim().replace(/\/+$/, "") || "https://colddoor.vercel.app";
