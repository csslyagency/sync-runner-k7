import { SkeletonHeader, SkeletonPage, SkeletonPanel, SkeletonRows, SkeletonStats } from "@/components/Skeletons";
import { Skeleton } from "@/components/ui";

/** Health: header, four tiles, the checks chart, the sources, then this workspace. */
export default function Loading() {
  return (
    <SkeletonPage>
      <SkeletonHeader eyebrow="w-24" title="w-72" lines={1} actions={["w-24"]} />
      <SkeletonStats />
      <SkeletonPanel title="w-52">
        <Skeleton className="h-[200px] rounded-xl" />
      </SkeletonPanel>
      <SkeletonPanel title="w-24">
        <SkeletonRows rows={6} />
      </SkeletonPanel>
      <SkeletonPanel title="w-36">
        <SkeletonRows rows={4} />
      </SkeletonPanel>
    </SkeletonPage>
  );
}
