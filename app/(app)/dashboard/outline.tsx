import { SkeletonChart, SkeletonHero, SkeletonPage, SkeletonPanel, SkeletonRows, SkeletonText } from "@/components/Skeletons";
import { Skeleton } from "@/components/ui";

/** Dashboard: dark hero with the four totals, emails per day, the four panels, then automation status. */
export default function Loading() {
  return (
    <SkeletonPage>
      <SkeletonHero titleLines={1} intro={1} actions={["sm:w-44", "sm:w-52"]} />

      <SkeletonChart />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SkeletonPanel title="w-28" aside="h-3 w-20">
          <SkeletonRows rows={3} />
        </SkeletonPanel>
        <SkeletonPanel title="w-32" aside="h-3 w-20">
          <SkeletonRows rows={3} />
        </SkeletonPanel>
        <SkeletonPanel title="w-24">
          <div className="flex items-end gap-2">
            <Skeleton className="h-7 w-8" />
            <Skeleton className="h-3.5 w-48 max-w-full" />
          </div>
          <SkeletonRows rows={2} className="mt-3" />
          <SkeletonText lines={2} className="mt-3" />
        </SkeletonPanel>
        <SkeletonPanel title="w-44">
          <div className="space-y-3">
            {["w-40", "w-36", "w-24", "w-16", "w-20"].map((w, i) => (
              <div key={i}>
                <div className="flex items-center justify-between gap-3 py-1">
                  <Skeleton className={`h-3.5 ${w}`} />
                  <Skeleton className="h-3.5 w-8" />
                </div>
                <Skeleton className="mt-1.5 h-1.5 rounded-full" />
                <Skeleton className="mt-1.5 h-2.5 w-24" />
              </div>
            ))}
          </div>
        </SkeletonPanel>
      </div>

      <SkeletonPanel title="w-28" aside="h-3 w-14">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {[3, 2, 2].map((n, i) => (
            <div key={i} className="space-y-2.5">
              <Skeleton className="h-3 w-24" />
              {Array.from({ length: n }, (_, j) => (
                <Skeleton key={j} className="h-3.5 w-40 max-w-full" />
              ))}
            </div>
          ))}
        </div>
      </SkeletonPanel>
    </SkeletonPage>
  );
}
