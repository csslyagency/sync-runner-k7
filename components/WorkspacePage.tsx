import type { ReactNode } from "react";
import { HereProvider } from "@/components/workspace-here";
import { PageHeader } from "@/components/ui";
import type { Tenant } from "@/lib/tenant";
import { MODES } from "@/lib/workspace-types";

type Work = NonNullable<Tenant["workspace"]>;

/**
 * The shell of every page of client work: its header, and the workspace its buttons belong to.
 * A page that isn't wrapped in it has buttons that do nothing (tests/workspace-pages.test.ts checks).
 */
export function WorkspacePage({
  w,
  eyebrow,
  title,
  subtitle,
  actions,
  children,
  className = "space-y-6",
}: {
  w: Work;
  eyebrow?: string;
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <HereProvider here={{ id: w.id, mode: w.mode }}>
      <div className={className}>
        <PageHeader eyebrow={eyebrow ?? `${MODES[w.mode].title} · ${w.name}`} title={title} subtitle={subtitle} actions={actions} />
        {children}
      </div>
    </HereProvider>
  );
}
