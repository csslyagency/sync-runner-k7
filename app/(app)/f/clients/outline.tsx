import { SkeletonHeader, SkeletonPage } from "@/components/Skeletons";
import { Skeleton } from "@/components/ui";

/** Clients: header, then the board's columns. */
export default function Loading() {
  return (
    <SkeletonPage className="space-y-5">
      <SkeletonHeader eyebrow="w-40" title="w-32" lines={1} actions={["w-28"]} />
      <div className="flex gap-3 overflow-hidden">
        {[2, 1, 2, 1, 1].map((cards, i) => (
          <div key={i} className="w-64 shrink-0 space-y-2 rounded-2xl bg-stone-100/70 p-2.5">
            <Skeleton className="h-4 w-24" />
            {Array.from({ length: cards }, (_, j) => (
              <Skeleton key={j} className="h-24 rounded-xl" />
            ))}
          </div>
        ))}
      </div>
    </SkeletonPage>
  );
}
