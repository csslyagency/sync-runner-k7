"use client";

import { useEffect, useRef, useState } from "react";
import { openWorkspaceAction } from "@/app/actions";
import { areaOf, productOf, WORKSPACE_ICON, type WorkspaceMode } from "@/lib/workspace-types";
import Link from "./Link";
import { PendingButton } from "./PendingButton";
import { Icon } from "./ui";

/** A workspace as the menu shows it: its own name, and which product it is. */
export interface MenuWorkspace {
  id: number;
  kind: "jobs" | "freelance";
  mode: WorkspaceMode | null;
  name: string;
}

const TINT = { jobs: "text-[#c4b8ff]", contractor: "text-[#fcd9a5]", freelance: "text-[#a5f3fc]" } as const;

/** Every workspace you may open, each one a tap away. The one you're in is ticked. */
export function WorkspaceList({ here, all, light = false }: { here: number; all: MenuWorkspace[]; light?: boolean }) {
  const line = light ? "text-ink hover:bg-canvas" : "text-white/80 hover:bg-white/[0.08] hover:text-white";
  return (
    <ul className="space-y-0.5">
      {all.map((w) => {
        const on = w.id === here;
        const inside = (
          <>
            <Icon name={WORKSPACE_ICON[areaOf(w)]} className={`h-4 w-4 shrink-0 ${light ? "text-muted" : TINT[areaOf(w)]}`} />
            <span className="min-w-0 flex-1 text-left">
              <span className="block truncate text-[13.5px] font-semibold">{w.name}</span>
              {w.kind !== "jobs" && <span className={`block text-[11.5px] ${light ? "text-muted" : "text-white/65"}`}>{productOf(w)}</span>}
            </span>
          </>
        );
        return (
          <li key={w.id}>
            {on ? (
              <span aria-current="true" className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 ${light ? "bg-brand-50 text-brand-700" : "bg-white/[0.08] text-white"}`}>
                {inside}
                <Icon name="check" className="h-3.5 w-3.5 shrink-0" />
              </span>
            ) : (
              <form action={openWorkspaceAction.bind(null, w.id, undefined)}>
                <PendingButton className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 transition ${line}`}>{inside}</PendingButton>
              </form>
            )}
          </li>
        );
      })}
      <li>
        <Link href="/start?choose=1" className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition ${line}`}>
          <Icon name="plus" className="h-4 w-4 shrink-0 opacity-60" />
          All workspaces, or set one up
        </Link>
      </li>
    </ul>
  );
}

/** The switch at the top of the sidebar: which workspace this is, and the others under it. */
export function WorkspaceMenu({ here, all }: { here: MenuWorkspace; all: MenuWorkspace[] }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  const area = areaOf(here);
  return (
    <div ref={box} className="relative z-10 mt-5">
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={open ? "workspaces" : undefined}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2.5 rounded-xl border border-white/10 bg-white/[0.05] px-3 py-2 text-left transition hover:border-white/20 hover:bg-white/[0.08]"
      >
        <Icon name={WORKSPACE_ICON[area]} className={`h-4 w-4 shrink-0 ${TINT[area]}`} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13.5px] font-semibold text-white/90">{here.name}</span>
          <span className="block truncate text-[11.5px] text-white/65">{here.kind === "jobs" ? "Your job search" : productOf(here)}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1 text-[11.5px] text-white/65">
          Switch
          <Icon name="chevron" className={`h-3 w-3 transition ${open ? "-rotate-90" : "rotate-90"}`} />
        </span>
      </button>
      {open && (
        <div id="workspaces" className="absolute inset-x-0 top-full mt-1.5 rounded-xl border border-white/15 bg-[#1b1730] p-1.5 shadow-[0_24px_60px_-12px_rgba(0,0,0,0.7)]">
          <WorkspaceList here={here.id} all={all} />
        </div>
      )}
    </div>
  );
}
