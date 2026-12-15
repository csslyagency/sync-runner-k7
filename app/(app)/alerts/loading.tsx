import { SkeletonHeader, SkeletonPage, SkeletonPanel } from "@/components/Skeletons";

/** Job alerts: Telegram, the companies you watch, filters, recent alerts. */
export default function Loading() {
  return (
    <SkeletonPage>
      <SkeletonHeader eyebrow="w-24" title="w-80 max-w-full" lines={["w-[32rem] max-w-full"]} />
      <SkeletonPanel title="w-24" intro={2} />
      <SkeletonPanel title="w-48" intro={2} />
      <SkeletonPanel title="w-20" intro={4} />
    </SkeletonPage>
  );
}
