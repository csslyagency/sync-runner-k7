import { SkeletonButtons, SkeletonHeader, SkeletonPage } from "@/components/Skeletons";
import { Skeleton } from "@/components/ui";

/** Welcome: header with the next-step button, the progress bar, then the six setup steps. */
export default function Loading() {
  return (
    <SkeletonPage>
      <SkeletonHeader eyebrow="w-24" title="w-[28rem]" wrap lines={2} actions={["w-56"]} />

      <div>
        <div className="flex items-center justify-between">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-3 w-8" />
        </div>
        <Skeleton className="mt-2 h-2 rounded-full" />
      </div>

      <div className="card divide-y divide-line">
        {["w-32", "w-44", "w-48", "w-40", "w-52", "w-44"].map((w, i) => (
          <div key={i} className="flex items-start gap-4 p-4 sm:p-5">
            <Skeleton className="h-8 w-8 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1">
              <Skeleton className={`mt-1 h-4 ${w}`} />
              <Skeleton className="mt-2.5 h-3.5 w-full max-w-lg" />
              <SkeletonButtons small className="mt-3" widths={["w-20", "w-20"]} />
            </div>
          </div>
        ))}
      </div>
    </SkeletonPage>
  );
}
