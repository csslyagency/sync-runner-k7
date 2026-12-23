"use client";

import { useEffect, useRef, useState } from "react";
import { createClientAction, setClientStageAction } from "@/app/actions";
import { WORK_CHIP, WORK_LABEL } from "@/lib/freelance/kinds";
import { STAGES, type Client, type Stage } from "@/lib/freelance/stages";
import Link from "./Link";
import { KeepForm } from "./KeepForm";
import { Select } from "./Select";
import { Icon, Spinner } from "./ui";
import { useHere } from "./workspace-here";
import { useAnswer, usePress } from "./press";

const BOARD: Stage[] = STAGES.map((s) => s.id).filter((s) => s !== "archived");
const label = (s: Stage) => STAGES.find((x) => x.id === s)?.label ?? s;
const money = (n: number | null, cur: string) => (n === null ? "" : `${cur} ${n.toLocaleString("en", { maximumFractionDigits: 0 })}`);
const today = () => new Date().toISOString().slice(0, 10);

function Card({ c, move }: { c: Client; move: (id: number, s: Stage) => void }) {
  const here = useHere();
  const due = c.remindOn && c.remindOn <= today();
  return (
    <div
      draggable
      onDragStart={(e) => e.dataTransfer.setData("text/plain", String(c.id))}
      className="cursor-grab rounded-xl border border-line bg-white p-3 shadow-[0_1px_2px_rgba(18,17,26,0.06)] active:cursor-grabbing"
    >
      <Link href={`${here.base}/clients/${c.id}`} className="block text-[14px] font-semibold leading-snug hover:underline">
        {c.name}
      </Link>
      {c.project && <p className="mt-0.5 line-clamp-2 text-xs text-muted">{c.project}</p>}
      <div className="mt-2 flex flex-wrap gap-1.5 text-[11.5px]">
        {c.stage === "won" && c.confirmedValue !== null ? (
          <span className="chip border-emerald-200 bg-emerald-50 text-emerald-700">{money(c.confirmedValue, c.currency)} confirmed</span>
        ) : (
          c.proposedValue !== null && <span className="chip border-line bg-stone-50 text-muted">{money(c.proposedValue, c.currency)} quoted</span>
        )}
        {here.mode === "combined" && <span className={`chip ${WORK_CHIP[c.belongs.work]}`}>{WORK_LABEL[c.belongs.work]}</span>}
        {c.remindOn && <span className={`chip ${due ? "border-amber-200 bg-amber-50 text-amber-800" : "border-line bg-white text-muted"}`}>{due ? "Due " : ""}{c.remindOn}</span>}
      </div>
      {c.nextStep && <p className="mt-1.5 text-xs text-ink/80">Next: {c.nextStep}</p>}
      <label className="mt-2 flex items-center gap-1.5 text-[11.5px] text-faint">
        <span className="sr-only">Move {c.name} to</span>
        Move to
        <select className="rounded border border-line bg-white px-1 py-0.5 text-[11.5px] text-ink" value={c.stage} onChange={(e) => move(c.id, e.target.value as Stage)}>
          {STAGES.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

/** The client CRM: a board of stages (drag a card, or pick its stage) or a table. */
export function ClientBoard({ clients, view }: { clients: Client[]; view: "board" | "table" }) {
  const here = useHere();
  const [rows, setRows] = useState(clients);
  const [over, setOver] = useState<Stage | null>(null);
  const [, press] = usePress();
  const strip = useRef<HTMLDivElement>(null);
  // the board opens at the first stage with cards (the early ones are often empty)
  useEffect(() => {
    const first = strip.current?.querySelector<HTMLElement>("section[data-full]");
    const box = strip.current;
    if (first && box) box.scrollLeft = Math.max(0, first.getBoundingClientRect().left - box.getBoundingClientRect().left + box.scrollLeft - 8);
  }, [view]);
  const move = (id: number, stage: Stage) => {
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, stage } : r)).filter((r) => r.stage !== "archived"));
    const was = rows.find((r) => r.id === id);
    const back = () => was && setRows((now) => (now.some((r) => r.id === id) ? now.map((r) => (r.id === id ? was : r)) : [...now, was]));
    press(() => setClientStageAction(here.id, id, stage), back);
  };
  if (view === "table")
    return (
      <div className="card overflow-x-auto p-0">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="border-b border-line text-left text-xs uppercase tracking-wide text-faint">
            <tr>
              {["Client", "Project", "Stage", "Quoted", "Confirmed", "Next step", "Reminder"].map((h) => (
                <th key={h} className="px-4 py-2.5 font-semibold">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {[...rows]
              .sort((a, b) => BOARD.indexOf(a.stage) - BOARD.indexOf(b.stage) || (a.updatedAt < b.updatedAt ? 1 : -1))
              .map((c) => (
                <tr key={c.id} className="hover:bg-canvas">
                  <td className="px-4 py-2.5 font-medium">
                    <Link href={`${here.base}/clients/${c.id}`} className="hover:underline">
                      {c.name}
                    </Link>
                  </td>
                  <td className="max-w-[16rem] truncate px-4 py-2.5 text-muted">{c.project}</td>
                  <td className="px-4 py-2.5">{label(c.stage)}</td>
                  <td className="px-4 py-2.5 tabular-nums">{money(c.proposedValue, c.currency)}</td>
                  <td className="px-4 py-2.5 tabular-nums">{c.stage === "won" ? money(c.confirmedValue, c.currency) : ""}</td>
                  <td className="max-w-[14rem] truncate px-4 py-2.5 text-muted">{c.nextStep}</td>
                  <td className={`px-4 py-2.5 ${c.remindOn && c.remindOn <= today() ? "font-medium text-amber-800" : "text-muted"}`}>{c.remindOn ?? ""}</td>
                </tr>
              ))}
          </tbody>
        </table>
        {!rows.length && <p className="p-5 text-sm text-muted">No clients yet.</p>}
      </div>
    );
  return (
    <div ref={strip} className="scroll-thin relative -mx-1 overflow-x-auto pb-3">
      <div className="flex min-w-max gap-3 px-1">
        {BOARD.map((s) => {
          const here = rows.filter((r) => r.stage === s);
          return (
            <section
              key={s}
              aria-label={label(s)}
              data-full={here.length ? "" : undefined}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(s);
              }}
              onDragLeave={() => setOver((o) => (o === s ? null : o))}
              onDrop={(e) => {
                e.preventDefault();
                setOver(null);
                const id = Number(e.dataTransfer.getData("text/plain"));
                if (id) move(id, s);
              }}
              className={`flex shrink-0 flex-col rounded-2xl border p-2.5 transition ${here.length || over === s ? "w-60" : "w-36"} ${over === s ? "border-brand-300 bg-brand-50/70" : "border-line bg-canvas/70"}`}
            >
              <h2 className="flex items-center justify-between px-1 pb-2 text-[13px] font-semibold">
                {label(s)}
                <span className="rounded-full bg-white px-2 text-xs font-medium text-muted">{here.length}</span>
              </h2>
              <div className="flex min-h-[3rem] flex-col gap-2">
                {here.map((c) => (
                  <Card key={c.id} c={c} move={move} />
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

/** A client you add yourself: a referral, an email, a call. */
export function AddClient() {
  const [open, setOpen] = useState(false);
  const here = useHere();
  const [message, action, pending] = useAnswer(createClientAction.bind(null, here.id));
  if (!open)
    return (
      <button type="button" className="btn btn-sm" onClick={() => setOpen(true)}>
        <Icon name="plus" className="h-3.5 w-3.5" /> Add a client
      </button>
    );
  return (
    <KeepForm action={action} className="card grid gap-3 p-4 sm:grid-cols-3">
      <label className="block">
        <span className="label">Client</span>
        <input name="name" required maxLength={120} className="input" placeholder="Company or person" />
      </label>
      <label className="block sm:col-span-2">
        <span className="label">Project</span>
        <input name="project" maxLength={200} className="input" placeholder="What they need" />
      </label>
      <label className="block">
        <span className="label">Contact</span>
        <input name="contactName" maxLength={120} className="input" />
      </label>
      <label className="block">
        <span className="label">Contact email</span>
        <input name="contactEmail" type="email" className="input" />
      </label>
      <label className="block">
        <span className="label">Stage</span>
        <Select name="stage" defaultValue="new" className="input">
          {STAGES.filter((s) => s.id !== "archived").map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </Select>
      </label>
      <div className="flex flex-wrap items-center gap-2 sm:col-span-3">
        <button className="btn btn-primary btn-sm" disabled={pending} aria-busy={pending || undefined}>
          {pending && <Spinner />}
          Add
        </button>
        <button type="button" className="btn btn-ghost btn-sm text-muted" onClick={() => setOpen(false)}>
          Cancel
        </button>
        {message && <span className="text-sm text-red-700">{message}</span>}
      </div>
    </KeepForm>
  );
}
