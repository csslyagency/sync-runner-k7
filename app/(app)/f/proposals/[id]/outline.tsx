import { SkeletonButtons, SkeletonField, SkeletonHeader, SkeletonPage } from "@/components/Skeletons";

/** One proposal or application: header, who it goes to, subject and text, its buttons. */
export default function Loading() {
  return (
    <SkeletonPage className="space-y-5">
      <SkeletonHeader eyebrow="w-44" title="w-96" lines={1} />
      <div className="card space-y-4 p-5 sm:p-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <SkeletonField label="w-16" />
          <SkeletonField label="w-16" />
        </div>
        <SkeletonField label="w-20" area="h-72" />
        <SkeletonButtons widths={["w-28", "w-28", "w-36"]} />
      </div>
    </SkeletonPage>
  );
}
