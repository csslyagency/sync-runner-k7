import { SkeletonCardList, SkeletonHeader, SkeletonPage, SkeletonPills } from "@/components/Skeletons";
import { Skeleton } from "@/components/ui";

/** Opportunities: header, the filters, the listings. */
export default function Loading() {
  return (
    <SkeletonPage className="space-y-5">
      <SkeletonHeader eyebrow="w-40" title="w-52" lines={2} />
      <SkeletonPills count={5} />
      <SkeletonPills count={6} />
      {/* search and filter, add one yourself */}
      {[0, 1].map((i) => (
        <div key={i} className="card px-5 py-3.5">
          <Skeleton className="h-4 w-40" />
        </div>
      ))}
      <SkeletonCardList count={4} variant="job" />
    </SkeletonPage>
  );
}
