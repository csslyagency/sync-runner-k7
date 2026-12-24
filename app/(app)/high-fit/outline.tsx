import { SkeletonCardList, SkeletonHeader, SkeletonPage, SkeletonPanel } from "@/components/Skeletons";

/** High-fit work: how everything came out, then the cards. */
export default function Loading() {
  return (
    <SkeletonPage>
      <SkeletonHeader eyebrow="w-24" title="w-56" lines={1} />
      <SkeletonPanel title="w-72" intro={1} />
      <SkeletonCardList count={4} />
    </SkeletonPage>
  );
}
