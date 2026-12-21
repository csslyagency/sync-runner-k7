import { SkeletonField, SkeletonForm, SkeletonHeader, SkeletonPage, SkeletonPanel, SkeletonText } from "@/components/Skeletons";
import { Skeleton } from "@/components/ui";

/** Profile: header, the application-answers form, then the profile form beside the read-out. */
export default function Loading() {
  return (
    <SkeletonPage>
      <SkeletonHeader eyebrow="w-20" title="w-56" lines={2} />

      <SkeletonForm title="w-64" intro={1} fields={8} area="h-16" submit="w-36" />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="card space-y-4 p-5 sm:p-6">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {["w-12", "w-48", "w-28", "w-28", "w-24", "w-36"].map((w, i) => (
              <SkeletonField key={i} label={w} />
            ))}
          </div>
          <SkeletonField label="w-20" />
          <SkeletonField label="w-full max-w-md" area="h-48" />
          <SkeletonField label="w-full max-w-sm" area="h-56" />
        </div>

        <SkeletonPanel title="w-28" aside="h-8 w-36 rounded-[10px]" className="self-start">
          <div className="space-y-5">
            {[3, 2, 3].map((lines, i) => (
              <div key={i}>
                <Skeleton className="h-3 w-36" />
                <SkeletonText lines={lines} className="mt-2.5" />
              </div>
            ))}
          </div>
        </SkeletonPanel>
      </div>
    </SkeletonPage>
  );
}
