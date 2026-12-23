import { SkeletonHeader, SkeletonPage } from "@/components/Skeletons";
import { Skeleton } from "@/components/ui";

/** Automation: header, how far it may go, what fits, what it did. */
export default function Loading() {
  return (
    <SkeletonPage>
      <SkeletonHeader eyebrow="w-40" title="w-80" lines={2} />
      <div className="card space-y-3 p-5 sm:p-6">
        <Skeleton className="h-5 w-40" />
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} className="h-16 w-full rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-40 w-full rounded-2xl" />
    </SkeletonPage>
  );
}
