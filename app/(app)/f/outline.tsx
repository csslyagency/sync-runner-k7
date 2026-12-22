import { SkeletonHeader, SkeletonPage, SkeletonPanel, SkeletonRows } from "@/components/Skeletons";
import { Skeleton } from "@/components/ui";

/** A workspace's Overview: header, four numbers, the clients, the set-up steps. */
export default function Loading() {
  return (
    <SkeletonPage>
      <SkeletonHeader eyebrow="w-40" title="w-56" lines={1} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="card p-4">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="mt-2.5 h-7 w-12" />
          </div>
        ))}
      </div>
      <SkeletonPanel title="w-20" intro={1} aside="h-3 w-24" />
      <SkeletonPanel title="w-48">
        <SkeletonRows rows={4} />
      </SkeletonPanel>
    </SkeletonPage>
  );
}
