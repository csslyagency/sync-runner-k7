import { SkeletonCardList, SkeletonHeader, SkeletonPage, SkeletonPills } from "@/components/Skeletons";

/** Opportunities: header, the filters, the listings. */
export default function Loading() {
  return (
    <SkeletonPage className="space-y-5">
      <SkeletonHeader eyebrow="w-40" title="w-52" lines={2} />
      <SkeletonPills count={5} />
      <SkeletonPills count={6} />
      <SkeletonCardList count={4} variant="job" />
    </SkeletonPage>
  );
}
