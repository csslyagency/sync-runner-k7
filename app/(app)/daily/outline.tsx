import { SkeletonHeader, SkeletonPage } from "@/components/Skeletons";
import { Skeleton } from "@/components/ui";

const LINK_W = ["w-48", "w-40", "w-52", "w-36"];

/** Daily searches: header, then one card per site with its list of search links, two columns from md up. */
export default function Loading() {
  return (
    <SkeletonPage className="mx-auto max-w-4xl space-y-6">
      <SkeletonHeader eyebrow="w-32" title="w-96" wrap lines={2} phoneLines={4} />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {[3, 6, 4, 3].map((links, i) => (
          <div key={i} className="card p-5 sm:p-6">
            <Skeleton className="h-5 w-56 max-w-full" />
            <Skeleton className="mt-2.5 h-3 w-full max-w-xs" />
            <div className="mt-2">
              {Array.from({ length: links }, (_, j) => (
                <div key={j} className="flex items-center justify-between gap-2 py-3.5">
                  <Skeleton className={`h-3.5 max-w-full ${LINK_W[j % LINK_W.length]}`} />
                  <Skeleton className="h-3.5 w-3.5 shrink-0 rounded" />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </SkeletonPage>
  );
}
