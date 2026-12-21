import { SkeletonField, SkeletonForm, SkeletonHeader, SkeletonPage, SkeletonText } from "@/components/Skeletons";
import { Skeleton } from "@/components/ui";

/** A connection card: service icon, name and status, what it does, then its key and model fields. */
function ConnectionCard({ wide = false }: { wide?: boolean }) {
  return (
    <div className={`card p-5 sm:p-6 ${wide ? "lg:col-span-2" : ""}`}>
      <div className="flex items-start gap-3">
        <Skeleton className="h-11 w-11 shrink-0 rounded-2xl" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-3 w-24" />
          </div>
          <SkeletonText lines={2} className="mt-2.5 max-w-md" />
        </div>
      </div>
      <div className="mt-5 space-y-4">
        <Skeleton className="h-3.5 w-48" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <SkeletonField label="w-48" />
          <SkeletonField label="w-56" />
        </div>
        <Skeleton className="h-10 w-32 rounded-control" />
      </div>
    </div>
  );
}

/** Settings: header, the Gemini, Brevo and Gmail cards, then the top of the Sending form. */
export default function Loading() {
  return (
    <SkeletonPage>
      <SkeletonHeader eyebrow="w-24" title="w-96" lines={2} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ConnectionCard />
        <ConnectionCard />
        <ConnectionCard wide />
      </div>

      <SkeletonForm title="w-24" intro={1} fields={2} area="h-20" submit={false}>
        <div className="mt-5">
          <Skeleton className="mb-2.5 mt-1 h-3.5 w-36" />
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {[0, 1].map((i) => (
              <div key={i} className="flex items-start gap-3 rounded-xl border border-line p-3">
                <Skeleton className="mt-0.5 h-4 w-4 shrink-0 rounded-full" />
                <div className="min-w-0 flex-1">
                  <Skeleton className="h-3.5 w-36" />
                  <Skeleton className="mt-2 h-3 w-full" />
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {["w-24", "w-32", "w-28", "w-20"].map((w, i) => (
            <SkeletonField key={i} label={w} />
          ))}
        </div>
      </SkeletonForm>
    </SkeletonPage>
  );
}
