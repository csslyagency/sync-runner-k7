import { SkeletonCardList, SkeletonHeader, SkeletonPage, SkeletonPills, SkeletonTable } from "@/components/Skeletons";
import { Skeleton } from "@/components/ui";

/** All startups: header, search and filter pills, the selection bar, then cards on phones and a table from md up. */
export default function Loading() {
  return (
    <SkeletonPage>
      <SkeletonHeader eyebrow="w-28" title="w-72" lines={1} />

      <div className="flex flex-col gap-3">
        <Skeleton className="h-10 rounded-control" />
        <SkeletonPills count={11} widths={["w-14", "w-28", "w-24", "w-28", "w-36", "w-28", "w-32", "w-12", "w-28", "w-32", "w-32"]} />
      </div>

      <div>
        <div className="-mx-4 mb-3 flex flex-wrap items-center gap-2 border-y border-line bg-white/90 px-4 py-2.5 sm:mx-0 sm:rounded-2xl sm:border">
          <Skeleton className="h-4 w-4 rounded" />
          <Skeleton className="h-3.5 w-12" />
          <Skeleton className="h-8 w-28 rounded-[10px]" />
          <Skeleton className="h-8 w-24 rounded-[10px]" />
          <Skeleton className="ml-auto h-8 w-24 rounded-[10px]" />
        </div>
        <SkeletonCardList variant="compact" count={5} className="md:hidden" />
        <SkeletonTable className="hidden md:block" rows={6} check ring cols={["w-40", "w-28", "w-36", "w-14"]} />
      </div>
    </SkeletonPage>
  );
}
