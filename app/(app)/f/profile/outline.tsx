import { SkeletonForm, SkeletonHeader, SkeletonPage } from "@/components/Skeletons";

/** The workspace's profile: header, then the form's cards. */
export default function Loading() {
  return (
    <SkeletonPage className="space-y-8">
      <SkeletonHeader eyebrow="w-40" title="w-56" lines={1} />
      <SkeletonForm title="w-44" intro={0} fields={5} area="h-24" submit={false} />
      <SkeletonForm title="w-36" intro={0} fields={4} area="h-28" submit={false} />
      <SkeletonForm title="w-20" intro={0} fields={0} area="h-32" submit={false} />
    </SkeletonPage>
  );
}
