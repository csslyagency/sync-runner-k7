import { DarkSkeleton, SkeletonCardList, SkeletonHero, SkeletonPage, SkeletonPanel, SkeletonPills, SkeletonText } from "@/components/Skeletons";
import { Skeleton } from "@/components/ui";

/**
 * Shown at once while a page's data loads. Shaped like Matches, the home page: the dark hero with its
 * tiles, search and filter pills, match cards, and the outreach column on wide screens. Pages with an
 * outline.tsx of their own use that one (components/PageLoading.tsx); any other falls back to this.
 */
export default function Loading() {
  return (
    <SkeletonPage>
      <SkeletonHero titleLines={1} actions={["sm:w-64", "sm:w-56", "sm:w-48"]} />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-4">
          <div className="flex flex-col gap-3">
            <Skeleton className="h-10 rounded-control" />
            <SkeletonPills count={12} />
          </div>
          <SkeletonCardList variant="match" count={3} />
        </div>

        {/* the outreach column: on phones it comes after the whole list, so it isn't drawn there */}
        <div className="hidden space-y-4 lg:block">
          <div className="card overflow-hidden">
            <div className="bg-gradient-to-br from-brand-600 to-brand-900 p-5">
              <div className="flex items-center justify-between">
                <DarkSkeleton className="h-3 w-24" />
                <DarkSkeleton className="h-4 w-4 rounded-md" />
              </div>
              <DarkSkeleton className="mt-3 h-8 w-14" />
              <DarkSkeleton className="mt-2.5 h-3.5 w-52" />
            </div>
            <div className="grid grid-cols-3 divide-x divide-line border-b border-line">
              {[0, 1, 2].map((i) => (
                <div key={i} className="flex flex-col items-center p-3">
                  <Skeleton className="mt-1 h-5 w-7" />
                  <Skeleton className="mt-3 h-3 w-14" />
                </div>
              ))}
            </div>
            <div className="p-4">
              <Skeleton className="h-10 rounded-control" />
            </div>
          </div>

          <SkeletonPanel title="w-32" aside="h-3 w-8">
            <SkeletonText lines={5} />
          </SkeletonPanel>

          <div className="card flex items-center gap-3 p-4 sm:p-5">
            <Skeleton className="h-10 w-10 shrink-0 rounded-xl" />
            <div className="min-w-0 flex-1">
              <Skeleton className="h-3.5 w-32" />
              <Skeleton className="mt-2 h-3 w-full" />
            </div>
          </div>

          <SkeletonText lines={3} className="px-1" />
        </div>
      </div>
    </SkeletonPage>
  );
}
