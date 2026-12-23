import { SkeletonHeader, SkeletonPage, SkeletonStats } from "@/components/Skeletons";
import { Skeleton } from "@/components/ui";

/** Numbers: header, four counts, the chart, two cards, the table. */
export default function Loading() {
  return (
    <SkeletonPage>
      <SkeletonHeader eyebrow="w-40" title="w-40" lines={2} />
      <SkeletonStats />
      <div className="card p-5 sm:p-6">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="mt-6 h-[260px] w-full rounded-xl" />
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {[0, 1].map((i) => (
          <div key={i} className="card p-5 sm:p-6">
            <Skeleton className="h-5 w-52" />
            <Skeleton className="mt-6 h-[240px] w-full rounded-xl" />
          </div>
        ))}
      </div>
    </SkeletonPage>
  );
}
