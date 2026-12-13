import { SkeletonCardList, SkeletonHeader, SkeletonPage, SkeletonPills } from "@/components/Skeletons";
import { Skeleton } from "@/components/ui";

/** Jobs: header, where-they-come-from line, tabs, the filter card (search, seven menus, sort), job cards. */
export default function Loading() {
  return (
    <SkeletonPage>
      <SkeletonHeader eyebrow="w-20" title="w-[30rem]" wrap lines={3} />

      <div className="-mt-2 flex flex-wrap gap-x-3 gap-y-2">
        {["w-36", "w-32", "w-44", "w-24", "w-14", "w-80"].map((w, i) => (
          <Skeleton key={i} className={`h-3 max-w-full ${w}`} />
        ))}
      </div>

      <SkeletonPills count={3} widths={["w-36", "w-24", "w-28"]} />

      <div className="card space-y-3 p-4 sm:p-5">
        <Skeleton className="h-10 rounded-control" />
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
          {[0, 1, 2, 3, 4, 5, 6].map((i) => (
            <Skeleton key={i} className="h-10 rounded-control" />
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Skeleton className="h-4 w-32" />
          <div className="flex items-center gap-2">
            <Skeleton className="h-3 w-8" />
            <Skeleton className="h-10 w-40 rounded-control" />
          </div>
        </div>
      </div>

      <SkeletonCardList variant="job" count={4} />
    </SkeletonPage>
  );
}
