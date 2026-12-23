/** The largest PDF that may go along, in MB. Vercel refuses requests over 4.5 MB before they arrive. Browser-safe. */
export const FILE_MAX_MB = 4;

/** The largest résumé or LinkedIn PDF you can upload: the same on Vercel, more on your own computer (next.config.ts). For the server. */
export const uploadMaxMb = (): number => (process.env.VERCEL ? FILE_MAX_MB : 10);
