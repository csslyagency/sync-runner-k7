import { SkeletonButtons, SkeletonChips, SkeletonPage, SkeletonPanel } from "@/components/Skeletons";
import { Skeleton } from "@/components/ui";

/** One job: back link, the job card, why it matches, apply kit beside the cover letter, interview prep. */
export default function Loading() {
  return (
    <SkeletonPage className="mx-auto max-w-4xl space-y-6">
      <Skeleton className="h-5 w-16" />

      <div className="card p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 flex-1 items-start gap-4">
            <Skeleton className="h-14 w-14 shrink-0 rounded-xl" />
            <div className="min-w-0 flex-1">
              <Skeleton className="h-3.5 w-48 max-w-full" />
              <Skeleton className="mt-3 h-6 w-80 max-w-full" />
              <Skeleton className="mt-3 h-3.5 w-full max-w-md" />
            </div>
          </div>
          <Skeleton className="h-7 w-16 rounded-full" />
        </div>
        <SkeletonChips className="mt-3" widths={["w-40", "w-20", "w-24", "w-28"]} />
        {/* Apply, then Save / Mark applied / Hide: on phones Apply is full width, with the others in one row under it */}
        <SkeletonButtons className="mt-4" widths={["w-full sm:w-44", "w-[30%] sm:w-24", "w-[30%] sm:w-32", "w-[30%] sm:w-20"]} />
      </div>

      <SkeletonPanel title="w-36">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {["w-56", "w-48", "w-52", "w-40"].map((w, i) => (
            <div key={i} className="flex items-center gap-2">
              <Skeleton className="h-4 w-4 shrink-0 rounded-full" />
              <Skeleton className={`h-3.5 max-w-full ${w}`} />
            </div>
          ))}
        </div>
        <SkeletonChips className="mt-3" widths={["w-28", "w-16", "w-20", "w-24"]} />
      </SkeletonPanel>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <SkeletonPanel title="w-24" intro={2}>
          <div className="divide-y divide-line">
            {["w-28", "w-44", "w-52", "w-36", "w-40"].map((w, i) => (
              <div key={i} className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <Skeleton className="h-3 w-16" />
                  <Skeleton className={`mt-2 h-3.5 max-w-full ${w}`} />
                </div>
                <Skeleton className="h-8 w-14 shrink-0 rounded-[10px]" />
              </div>
            ))}
          </div>
          <SkeletonButtons className="mt-4" widths={["w-52", "w-28"]} />
        </SkeletonPanel>
        <SkeletonPanel title="w-48" intro={1}>
          <Skeleton className="h-10 w-60 max-w-full rounded-control" />
        </SkeletonPanel>
      </div>

      <SkeletonPanel title="w-32" intro={1}>
        <Skeleton className="h-10 w-52 max-w-full rounded-control" />
      </SkeletonPanel>
    </SkeletonPage>
  );
}
