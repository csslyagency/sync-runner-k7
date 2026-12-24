import type { RoleLinks } from "@/lib/search-links";
import { Icon } from "./ui";

/** Searches to open yourself: what's searched for, and the sites it opens on. */
export function SearchLinks({ list }: { list: RoleLinks[] }) {
  return (
    <ul className="divide-y divide-line">
      {list.map((r) => (
        <li key={r.role} className="grid gap-2 py-3 sm:grid-cols-[14rem_1fr] sm:items-baseline">
          <span className="text-sm font-medium">{r.role}</span>
          <span className="flex flex-wrap gap-x-4 gap-y-2 text-[13px]">
            {r.links.map((l) => (
              <a key={l.label} href={l.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-brand-600 hover:underline">
                {l.label} <Icon name="external" className="h-3 w-3" />
              </a>
            ))}
          </span>
        </li>
      ))}
    </ul>
  );
}
