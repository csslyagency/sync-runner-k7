import { SkeletonForm, SkeletonHeader, SkeletonPage, SkeletonPanel, SkeletonRows } from "@/components/Skeletons";

/** One client: header, what's known beside what happened. */
export default function Loading() {
  return (
    <SkeletonPage className="space-y-5">
      <SkeletonHeader eyebrow="w-40" title="w-64" lines={1} />
      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <SkeletonForm title="w-20" intro={0} fields={6} area="h-24" />
        <SkeletonPanel title="w-20">
          <SkeletonRows rows={4} />
        </SkeletonPanel>
      </div>
    </SkeletonPage>
  );
}
