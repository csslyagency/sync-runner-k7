/** True when running on Vercel: no lasting disk, no Chrome install, functions stop after 5 minutes. */
export const isHosted = (): boolean => Boolean(process.env.VERCEL);

/** How long one background job may run on Vercel before it stops and lets you continue (seconds). */
export const HOSTED_BUDGET_S = 240;
