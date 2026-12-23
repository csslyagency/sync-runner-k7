import { SkeletonHeader, SkeletonPage, SkeletonPanel, SkeletonRows, SkeletonTable } from "@/components/Skeletons";

/** Contractor or freelance: header, the counts by kind, the ones only you can sort. */
export default function Loading() {
  return (
    <SkeletonPage>
      <SkeletonHeader eyebrow="w-40" title="w-72" lines={2} />
      <SkeletonTable rows={6} cols={["w-12", "w-12", "w-12"]} />
      <SkeletonPanel title="w-32" intro={1}>
        <SkeletonRows rows={4} />
      </SkeletonPanel>
    </SkeletonPage>
  );
}
