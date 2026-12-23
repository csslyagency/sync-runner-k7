import { mayDo, siteForAll, type SiteRule } from "../extension/sites.js";

export { mayDo };

/** What a page's site allows (extension/sites.js): the same list the extension goes by, checked here once more. */
export const siteOf = (urls: string[]): SiteRule => siteForAll(urls);
