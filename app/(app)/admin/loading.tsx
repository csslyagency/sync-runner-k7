import { SkeletonButtons, SkeletonChips, SkeletonField, SkeletonHeader, SkeletonPage, SkeletonPanel } from "@/components/Skeletons";
import { Skeleton } from "@/components/ui";

/** Admin: header, sign-ups and seat limit, the four database meters, then the list of accounts. */
export default function Loading() {
  return (
    <SkeletonPage>
      <SkeletonHeader eyebrow="w-16" title="w-80" lines={1} />

      <SkeletonPanel title="w-24" intro={1} aside="h-8 w-28 rounded-[10px]">
        <div className="flex flex-wrap items-end gap-2">
          <SkeletonField label="w-36" className="w-28" />
          <Skeleton className="h-10 w-16 rounded-control" />
        </div>
      </SkeletonPanel>

      <SkeletonPanel title="w-72" intro={1}>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {["w-28", "w-32", "w-24", "w-16"].map((w, i) => (
            <div key={i} className="rounded-xl bg-canvas p-3">
              <div className="flex justify-between gap-2">
                <Skeleton className="h-3 w-16" />
                <Skeleton className="h-3 w-8" />
              </div>
              <Skeleton className={`mt-2 h-4 ${w}`} />
              <Skeleton className="mt-3 h-1.5 rounded-full" />
            </div>
          ))}
        </div>
      </SkeletonPanel>

      <div className="card overflow-hidden">
        <div className="p-5 sm:p-6">
          <Skeleton className="h-5 w-24" />
          <Skeleton className="mt-2.5 h-3.5 w-full max-w-xl" />
        </div>
        <div className="divide-y divide-line border-t border-line">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:p-5">
              <div className="min-w-0 flex-1">
                <Skeleton className="h-4 w-36" />
                <Skeleton className="mt-2 h-3.5 w-52 max-w-full" />
                <SkeletonChips className="mt-2.5" widths={["w-16", "w-16", "w-36"]} />
              </div>
              <SkeletonButtons small widths={["w-32", "w-28", "w-24", "w-16"]} />
            </div>
          ))}
        </div>
      </div>
    </SkeletonPage>
  );
}
