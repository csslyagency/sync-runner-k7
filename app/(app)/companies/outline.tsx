import { SkeletonCardList, SkeletonHeader, SkeletonPage, SkeletonPanel, SkeletonPills } from "@/components/Skeletons";

/** Companies that hire abroad: the two views, the filter, then the companies. */
export default function Loading() {
  return (
    <SkeletonPage>
      <SkeletonHeader eyebrow="w-24" title="w-80" lines={1} />
      <SkeletonPills count={2} widths={["w-36", "w-28"]} />
      <SkeletonPanel title="w-72" intro={1} />
      <SkeletonCardList count={4} />
    </SkeletonPage>
  );
}
