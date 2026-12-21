import { SkeletonHeader, SkeletonPage, SkeletonPanel } from "@/components/Skeletons";

/** Replies: the numbers, the filters, the list. */
export default function Loading() {
  return (
    <SkeletonPage>
      <SkeletonHeader eyebrow="w-20" title="w-72 max-w-full" lines={["w-[30rem] max-w-full"]} />
      <SkeletonPanel title="w-40" intro={1} />
      <SkeletonPanel title="w-32" intro={4} />
    </SkeletonPage>
  );
}
