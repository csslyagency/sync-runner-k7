import { SkeletonHeader, SkeletonPage, SkeletonRows } from "@/components/Skeletons";
import { Skeleton } from "@/components/ui";

/** Proposals or applications: header, drafts, what was sent. */
export default function Loading() {
  return (
    <SkeletonPage>
      <SkeletonHeader eyebrow="w-40" title="w-44" lines={1} />
      {["w-20", "w-14"].map((title, i) => (
        <div key={i} className="space-y-3">
          <Skeleton className={`h-5 ${title}`} />
          <div className="card px-4 sm:px-5">
            <SkeletonRows rows={3} />
          </div>
        </div>
      ))}
    </SkeletonPage>
  );
}
