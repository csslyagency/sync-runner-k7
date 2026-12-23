import { SITES, type SiteMode } from "@/extension/sites.js";

const GROUPS: { mode: SiteMode; title: string; about: string }[] = [
  { mode: "submit", title: "Fills, and may submit by itself", about: "Their terms leave room for it. Only for your list, only if you switched it on, and never with a CAPTCHA or an open question." },
  { mode: "fill", title: "Fills; you press Submit", about: "Their terms aren't clear on tools that submit, or their forms look for them. A company's own careers site is in this group too." },
  { mode: "press", title: "Fills only when you press Fill on the page", about: "Not in background tabs." },
  { mode: "hand", title: "Fills nothing", about: "Their terms rule tools out, or can't be read. The ColdDoor popup has your details there, to copy." },
];

/** What the extension does on which site, from the same list it goes by (extension/sites.js). */
export function ExtensionSites() {
  return (
    <details className="group text-sm">
      <summary className="cursor-pointer font-medium text-brand-700">What it does on which site</summary>
      <p className="mt-2 text-xs text-muted">From each site&apos;s own published terms, read in December 2026.</p>
      <dl className="mt-3 space-y-3">
        {GROUPS.map((g) => (
          <div key={g.mode}>
            <dt className="font-medium">{g.title}</dt>
            <dd className="text-muted">
              {SITES.filter((s) => s.mode === g.mode)
                .map((s) => s.name)
                .join(", ")}
              . <span className="block text-xs">{g.about}</span>
            </dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
