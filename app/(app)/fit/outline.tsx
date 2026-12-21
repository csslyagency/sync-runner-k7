import { SkeletonHeader, SkeletonPage, SkeletonPanel, SkeletonTable, SkeletonText } from "@/components/Skeletons";
import { Skeleton } from "@/components/ui";

/** Best fit: header, the two PDF uploads, fix-these-first, then the skills table beside the LinkedIn texts. */
export default function Loading() {
  return (
    <SkeletonPage>
      <SkeletonHeader eyebrow="w-20" title="w-[34rem]" wrap lines={2} />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {[0, 1].map((i) => (
          <div key={i} className="rounded-xl border border-stone-200 p-4">
            <Skeleton className="h-4 w-56 max-w-full" />
            <SkeletonText lines={2} className="mt-2.5" />
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Skeleton className="h-7 w-52 max-w-full rounded-lg" />
              <Skeleton className="h-10 w-24 rounded-control" />
            </div>
          </div>
        ))}
      </div>

      <SkeletonPanel title="w-32">
        <div className="space-y-2">
          {["w-72", "w-60", "w-80"].map((w, i) => (
            <div key={i} className="flex items-center gap-2">
              <Skeleton className="h-6 w-12 shrink-0 rounded-full" />
              <Skeleton className={`h-3.5 max-w-full ${w}`} />
            </div>
          ))}
        </div>
      </SkeletonPanel>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <SkeletonPanel title="w-52" intro={2}>
          <Skeleton className="h-12 rounded-lg" />
          <SkeletonTable framed={false} dense lead={false} rows={6} cols={["w-24", "w-16", "w-4", "w-4"]} className="mt-3" />
        </SkeletonPanel>
        <SkeletonPanel title="w-48" intro={3}>
          <div className="space-y-4">
            {[
              ["w-20", "h-[4.5rem]"],
              ["w-14", "h-64"],
              ["w-72", "h-40"],
            ].map(([label, height], i) => (
              <div key={i}>
                <div className="flex items-center justify-between gap-3">
                  <Skeleton className={`h-3.5 max-w-full ${label}`} />
                  <Skeleton className="h-3 w-10 shrink-0" />
                </div>
                <Skeleton className={`mt-2 rounded-control ${height}`} />
              </div>
            ))}
          </div>
        </SkeletonPanel>
      </div>
    </SkeletonPage>
  );
}
