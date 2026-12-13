import { SkeletonField, SkeletonHeader, SkeletonPage, SkeletonPanel } from "@/components/Skeletons";
import { Skeleton } from "@/components/ui";

/** Account: name and email, the change-password form, then the note about your data. */
export default function Loading() {
  return (
    <SkeletonPage>
      <SkeletonHeader eyebrow="w-20" title="w-56" lines={["w-56 max-w-full"]} />

      <SkeletonPanel title="w-24" intro={1}>
        <div className="grid max-w-md grid-cols-1 gap-3">
          <SkeletonField label="w-32" />
          <SkeletonField label="w-64" />
          <Skeleton className="h-10 w-40 rounded-control" />
        </div>
      </SkeletonPanel>

      <SkeletonPanel title="w-24" intro={3} />
    </SkeletonPage>
  );
}
