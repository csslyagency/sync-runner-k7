import { SkeletonButtons, SkeletonChips, SkeletonDraftCard, SkeletonPage, SkeletonPanel } from "@/components/Skeletons";
import { Skeleton } from "@/components/ui";

/** One startup: back link, the company card, why it fits, who to write to, the email, then open roles. */
export default function Loading() {
  return (
    <SkeletonPage className="mx-auto max-w-4xl space-y-6">
      <Skeleton className="h-5 w-20" />

      <div className="card p-5 sm:p-6">
        <div className="flex items-start gap-4">
          <Skeleton className="h-14 w-14 shrink-0 rounded-xl" />
          <div className="min-w-0 flex-1">
            <Skeleton className="h-7 w-56 max-w-full" />
            <Skeleton className="mt-3 h-4 w-full max-w-md" />
            <SkeletonChips className="mt-3" widths={["w-16", "w-24", "w-32"]} />
          </div>
          <Skeleton className="h-[52px] w-[52px] shrink-0 rounded-full" />
        </div>
        <SkeletonButtons className="mt-4" widths={["w-28", "w-28", "w-20"]} />
      </div>

      <SkeletonPanel title="w-28" intro={1}>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {["w-56", "w-44", "w-52", "w-40"].map((w, i) => (
            <div key={i} className="flex items-center gap-2">
              <Skeleton className="h-4 w-4 shrink-0 rounded-full" />
              <Skeleton className={`h-3.5 max-w-full ${w}`} />
            </div>
          ))}
        </div>
      </SkeletonPanel>

      <SkeletonPanel title="w-32" aside="h-8 w-52 max-w-[45%] rounded-[10px]">
        <div className="divide-y divide-line">
          {[0, 1].map((i) => (
            <div key={i} className="py-3 first:pt-0">
              <div className="flex flex-wrap items-center gap-2">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-3.5 w-24" />
                <Skeleton className="h-6 w-24 rounded-full" />
              </div>
              <Skeleton className="mt-2.5 h-3.5 w-56 max-w-full" />
            </div>
          ))}
        </div>
      </SkeletonPanel>

      <div className="space-y-3">
        <Skeleton className="h-6 w-16" />
        <SkeletonDraftCard />
      </div>

      <div className="space-y-3">
        <Skeleton className="h-6 w-36" />
        <div className="card p-5">
          <div className="flex flex-wrap items-center gap-2">
            <Skeleton className="h-5 w-56 max-w-full" />
            <Skeleton className="ml-auto h-3 w-10" />
          </div>
          <SkeletonChips className="mt-2" widths={["w-32", "w-24", "w-20"]} />
          <Skeleton className="mt-3 h-3.5 w-24" />
          <SkeletonButtons small className="mt-3" widths={["w-32", "w-24"]} />
        </div>
      </div>
    </SkeletonPage>
  );
}
