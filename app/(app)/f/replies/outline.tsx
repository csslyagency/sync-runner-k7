import { SkeletonHeader, SkeletonPage, SkeletonRows } from "@/components/Skeletons";
import { Skeleton } from "@/components/ui";

/** Replies: header, the numbers, tabs, the search row, the answers. */
export default function Loading() {
  return (
    <SkeletonPage>
      <SkeletonHeader eyebrow="w-40" title="w-36" lines={2} />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <Skeleton key={i} className="h-[88px] rounded-2xl" />
        ))}
      </div>
      <div className="flex gap-2">
        {["w-16", "w-24", "w-24", "w-20"].map((x, i) => (
          <Skeleton key={i} className={`h-9 ${x} rounded-full`} />
        ))}
      </div>
      <Skeleton className="h-20 w-full rounded-2xl" />
      <div className="card px-4 sm:px-5">
        <SkeletonRows rows={4} />
      </div>
    </SkeletonPage>
  );
}
