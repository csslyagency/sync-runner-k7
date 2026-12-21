import { SkeletonChips, SkeletonDraftCard, SkeletonHeader, SkeletonPage, SkeletonPills } from "@/components/Skeletons";
import { Skeleton } from "@/components/ui";

/** Outbox: header, the sending card (status, today's sends, autopilot and buttons), tabs, the selection bar, emails. */
export default function Loading() {
  return (
    <SkeletonPage>
      <SkeletonHeader eyebrow="w-20" title="w-72" lines={2} />

      <div className="card overflow-hidden">
        <div className="grid grid-cols-1 gap-4 p-5 md:grid-cols-[1fr_auto] md:items-center">
          <div className="min-w-0">
            <SkeletonChips widths={["w-36", "w-40"]} />
            <Skeleton className="mt-3 h-3.5 w-72 max-w-full" />
            <div className="mt-4 max-w-md">
              <div className="flex justify-between">
                <Skeleton className="h-3 w-24" />
                <Skeleton className="h-3 w-12" />
              </div>
              <Skeleton className="mt-2 h-2 rounded-full" />
            </div>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row md:w-80 md:flex-col">
            <div className="rounded-xl border border-line bg-canvas/60 p-3 sm:flex-1 md:flex-none">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="mt-2.5 h-3 w-full" />
              <Skeleton className="mt-3 h-8 w-20 rounded-[10px]" />
            </div>
            <Skeleton className="h-10 rounded-control sm:flex-1 md:flex-none" />
            <Skeleton className="h-10 rounded-control sm:flex-1 md:flex-none" />
            <Skeleton className="h-10 rounded-control sm:flex-1 md:flex-none" />
          </div>
        </div>
      </div>

      <SkeletonPills count={6} widths={["w-32", "w-32", "w-32", "w-24", "w-40", "w-28"]} />

      <div>
        <div className="-mx-4 mb-3 flex flex-wrap items-center gap-2 border-y border-line bg-white/90 px-4 py-2.5 sm:mx-0 sm:rounded-2xl sm:border">
          <Skeleton className="h-4 w-4 rounded" />
          <Skeleton className="h-3.5 w-16" />
          <Skeleton className="h-8 w-20 rounded-[10px]" />
          <Skeleton className="h-8 w-14 rounded-[10px]" />
        </div>
        <div className="grid grid-cols-1 gap-3">
          <SkeletonDraftCard check />
          <SkeletonDraftCard check />
        </div>
      </div>
    </SkeletonPage>
  );
}
