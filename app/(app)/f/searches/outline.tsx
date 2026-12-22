import { SkeletonForm, SkeletonHeader, SkeletonPage, SkeletonPanel, SkeletonPills, SkeletonRows } from "@/components/Skeletons";

/** What you look for: roles to pick, the two forms, then the searches to open yourself. */
export default function Loading() {
  return (
    <SkeletonPage>
      <SkeletonHeader eyebrow="w-40" title="w-56" lines={1} />
      <SkeletonPanel title="w-24" intro={1}>
        <SkeletonPills count={12} />
      </SkeletonPanel>
      <SkeletonForm title="w-52" fields={4} submit={false} />
      <SkeletonForm title="w-44" fields={8} grid="sm:grid-cols-3" />
      <SkeletonPanel title="w-52" intro={2}>
        <SkeletonRows rows={4} />
      </SkeletonPanel>
    </SkeletonPage>
  );
}
