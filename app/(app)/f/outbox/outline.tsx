import { SkeletonHeader, SkeletonPage, SkeletonRows } from "@/components/Skeletons";
import { Skeleton } from "@/components/ui";

/** Outbox: header, tabs, the search row, what was sent. */
export default function Loading() {
  return (
    <SkeletonPage>
      <SkeletonHeader eyebrow="w-40" title="w-36" lines={2} />
      <div className="flex gap-2">
        {["w-16", "w-24", "w-20"].map((x) => (
          <Skeleton key={x} className={`h-9 ${x} rounded-full`} />
        ))}
      </div>
      <Skeleton className="h-20 w-full rounded-2xl" />
      <div className="card px-4 sm:px-5">
        <SkeletonRows rows={5} />
      </div>
    </SkeletonPage>
  );
}
