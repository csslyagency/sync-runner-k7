import { SkeletonForm, SkeletonHeader, SkeletonPage, SkeletonPanel, SkeletonPills } from "@/components/Skeletons";

/** A workspace's settings: header, the switch, its name, what it's for, the AI connections. */
export default function Loading() {
  return (
    <SkeletonPage>
      <SkeletonHeader eyebrow="w-40" title="w-36" lines={1} />
      <SkeletonPanel title="w-28" intro={1}>
        <SkeletonPills count={3} widths={["w-44", "w-40", "w-32"]} />
      </SkeletonPanel>
      <SkeletonForm title="w-52" intro={0} fields={1} submit="w-24" />
      <SkeletonPanel title="w-56" intro={1}>
        <SkeletonPills count={6} />
      </SkeletonPanel>
      <SkeletonForm title="w-40" intro={2} fields={2} />
    </SkeletonPage>
  );
}
