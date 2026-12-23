import { SkeletonHeader, SkeletonPage, SkeletonPanel, SkeletonRows } from "@/components/Skeletons";

/** Job sources: header, then each group of them. */
export default function Loading() {
  return (
    <SkeletonPage>
      <SkeletonHeader eyebrow="w-40" title="w-40" lines={1} />
      {[6, 4].map((rows, i) => (
        <SkeletonPanel key={i} title="w-36" intro={1}>
          <SkeletonRows rows={rows} />
        </SkeletonPanel>
      ))}
    </SkeletonPage>
  );
}
