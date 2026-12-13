import { SOURCE_HOME, sourceLabel } from "@/lib/sources";

/**
 * The source of a job, linked back to it. Adzuna's terms ask for an "Adzuna" label at least
 * 116 × 23 px linking to adzuna.in next to each of its ads; others ask for a credit link.
 */
export function SourceCredit({ source }: { source: string }) {
  const home = SOURCE_HOME[source];
  if (source === "adzuna")
    return (
      <a
        href={home}
        target="_blank"
        rel="noopener"
        className="inline-flex h-[23px] min-w-[116px] items-center justify-center rounded-md bg-[#2b3a67] px-2 text-[12px] font-bold tracking-wide text-white"
        title="Jobs by Adzuna"
      >
        Jobs by Adzuna
      </a>
    );
  if (!home) return <span className="chip text-faint">{sourceLabel(source)}</span>;
  return (
    <a href={home} target="_blank" rel="noopener" className="chip text-muted hover:text-ink" title={`Listed on ${sourceLabel(source)}`}>
      via {sourceLabel(source)}
    </a>
  );
}
