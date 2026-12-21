import { SkeletonChips, SkeletonHeader, SkeletonPage, SkeletonText } from "@/components/Skeletons";
import { Skeleton } from "@/components/ui";

const NAV_W = ["w-28", "w-24", "w-20", "w-32", "w-16", "w-24", "w-20", "w-24"];
const STEP_W = ["w-full", "w-5/6", "w-2/3", "w-3/4"];

/** Guides: header, the guide list (a scrolling row on phones, a column from lg up), then the guide cards. */
export default function Loading() {
  return (
    <SkeletonPage>
      <SkeletonHeader eyebrow="w-20" title="w-96" lines={2} />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[220px_1fr]">
        <div className="flex gap-2 overflow-hidden pb-1 lg:flex-col lg:gap-1 lg:self-start">
          {NAV_W.map((w, i) => (
            <div key={i} className="flex shrink-0 items-center gap-2 px-3 py-3">
              <Skeleton className="h-4 w-4 shrink-0 rounded" />
              <Skeleton className={`h-3.5 ${w}`} />
            </div>
          ))}
        </div>

        <div className="space-y-5">
          {[5, 4].map((steps, i) => (
            <div key={i} className="card p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <Skeleton className="h-9 w-9 shrink-0 rounded-xl" />
                  <Skeleton className="h-5 w-44" />
                </div>
                <SkeletonChips widths={["w-12", "w-28", "w-14"]} />
              </div>
              <SkeletonText lines={2} className="mt-4 max-w-3xl" />
              <div className="mt-5 space-y-3">
                {Array.from({ length: steps }, (_, j) => (
                  <div key={j} className="flex items-center gap-3">
                    <Skeleton className="h-6 w-6 shrink-0 rounded-full" />
                    <Skeleton className={`h-3.5 max-w-full ${STEP_W[j % STEP_W.length]}`} />
                  </div>
                ))}
              </div>
              <div className="mt-4 space-y-2 rounded-xl bg-canvas/70 p-3.5">
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-3 w-2/3" />
              </div>
              <Skeleton className="mt-4 h-8 w-40 rounded-[10px]" />
            </div>
          ))}
        </div>
      </div>
    </SkeletonPage>
  );
}
