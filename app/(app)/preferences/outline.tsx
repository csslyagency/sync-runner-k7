import { SkeletonForm, SkeletonHeader, SkeletonPage, SkeletonPanel, SkeletonPills } from "@/components/Skeletons";

/** Opportunity preferences: what's here now, the roles to pick, then the forms. */
export default function Loading() {
  return (
    <SkeletonPage>
      <SkeletonHeader eyebrow="w-24" title="w-64" lines={1} />
      <SkeletonPanel title="w-40" intro={1}>
        <SkeletonPills count={12} />
      </SkeletonPanel>
      <SkeletonForm title="w-56" fields={5} submit={false} />
      <SkeletonForm title="w-52" fields={3} submit={false} />
      <SkeletonForm title="w-44" fields={4} />
    </SkeletonPage>
  );
}
