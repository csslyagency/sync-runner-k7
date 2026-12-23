"use client";

import { useState, useTransition } from "react";
import { forgetSkillAction, saySkillAction, sayTotalAction } from "@/app/actions";
import type { TimeRow } from "@/lib/skill-facts";
import { Icon, Spinner } from "./ui";
import { useHere } from "./workspace-here";
import { whyNot } from "./why-not";

const FIRST = 12;
type Basis = TimeRow["basis"];
const BASIS: Record<"work" | "own", string> = { work: "in paid work", own: "in your own projects" };

/** Years, months and what kind of work, typed once; the skill's name too when it's a new one. */
function Editor({ row, total, onDone }: { /** null: a skill that isn't on the list yet */ row: TimeRow | null; total?: { months: number | null; said: boolean }; onDone: () => void }) {
  const here = useHere();
  const start0 = total ? total.months : row?.months;
  const [name, setName] = useState(row?.skill ?? "");
  const [years, setYears] = useState(start0 ? String(Math.floor(start0 / 12)) : "");
  const [months, setMonths] = useState(start0 ? String(start0 % 12) : "");
  const [basis, setBasis] = useState<Basis>(row?.basis ?? null);
  const [pending, start] = useTransition();
  const [doing, setDoing] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const run = (what: string, task: () => Promise<string | null | void>) => {
    setDoing(what);
    setProblem(null);
    start(async () => {
      try {
        const wrong = await task();
        if (wrong) setProblem(wrong);
        else onDone();
      } catch (e) {
        setProblem(whyNot(e));
      }
    });
  };
  const wheel = (what: string) => pending && doing === what && <Spinner />;
  const length = Math.round((Number(years) || 0) * 12 + (Number(months) || 0));
  const save = () => run("save", () => (total ? sayTotalAction(here.id, length) : saySkillAction(here.id, name, length, basis)));
  const what = total ? "all your work" : row ? row.skill : "the skill";
  return (
    <form
      className="mt-2 space-y-3 rounded-xl border border-line bg-canvas/60 p-3.5"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <div className="flex flex-wrap items-end gap-3">
        {!row && !total && (
          <label className="min-w-0 flex-1 basis-44">
            <span className="label">Skill</span>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Java" autoFocus />
          </label>
        )}
        <label className="w-20">
          <span className="label">Years</span>
          <input className="input" type="number" min={0} max={60} step={1} inputMode="numeric" value={years} onChange={(e) => setYears(e.target.value)} aria-label={`Years with ${what}`} autoFocus={Boolean(row || total)} />
        </label>
        <label className="w-20">
          <span className="label">Months</span>
          <input className="input" type="number" min={0} max={11} step={1} inputMode="numeric" value={months} onChange={(e) => setMonths(e.target.value)} aria-label={`Months with ${what}, on top of the years`} />
        </label>
        {!total && (
          <label className="min-w-0 basis-44">
            <span className="label">Used</span>
            <select className="input" value={basis ?? ""} onChange={(e) => setBasis((e.target.value || null) as Basis)}>
              <option value="">Not said</option>
              <option value="work">In paid work</option>
              <option value="own">In my own projects</option>
            </select>
          </label>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn btn-sm btn-primary" disabled={pending || !length || (!row && !total && !name.trim())} aria-busy={(pending && doing === "save") || undefined}>
          {wheel("save")}Save
        </button>
        {!total && (row || name.trim()) && row?.from !== "none" && (
          <button type="button" className="btn btn-sm" disabled={pending} aria-busy={(pending && doing === "none") || undefined} onClick={() => run("none", () => saySkillAction(here.id, row?.skill ?? name, null))}>
            {wheel("none")}I don&apos;t have it
          </button>
        )}
        {((row && (row.from === "you" || row.from === "none")) || total?.said) && (
          <button type="button" className="btn btn-sm" disabled={pending} aria-busy={(pending && doing === "forget") || undefined} onClick={() => run("forget", () => (total ? sayTotalAction(here.id, null) : forgetSkillAction(here.id, row!.skill)))}>
            {wheel("forget")}Use the dates instead
          </button>
        )}
        <button type="button" className="btn btn-sm btn-ghost text-muted" disabled={pending} onClick={onDone}>
          Cancel
        </button>
      </div>
      {problem && (
        <p role="alert" className="text-xs text-red-700">
          {problem}
        </p>
      )}
    </form>
  );
}

function Skill({ r }: { r: TimeRow }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <div className="min-w-0 flex-1 basis-60">
          <p className="text-sm">
            <span className="font-semibold">{r.skill}</span>{" "}
            <span className={r.time ? (r.from === "none" ? "text-muted" : "text-ink") : "text-amber-800"}>{r.time ?? "How long? Nobody has said"}</span>
            {r.from === "you" && r.basis && <span className="text-muted"> {BASIS[r.basis]}</span>}
          </p>
          {r.parts.length > 0 ? (
            <details className="mt-0.5 text-xs text-muted">
              <summary className="cursor-pointer">From the dates of {r.parts.length === 1 ? r.parts[0].what : `${r.parts.length} roles`}</summary>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                {r.parts.map((p) => (
                  <li key={`${p.what}${p.dates}`}>
                    {p.what} ({p.dates}){p.via && `, which names ${p.via}`}
                  </li>
                ))}
              </ul>
              <p className="mt-1">{r.why}</p>
            </details>
          ) : (
            <p className="mt-0.5 text-xs text-muted">
              {r.why}
              {r.dates && ` The dates say ${r.dates}.`}
            </p>
          )}
          {r.check && <p className="mt-0.5 text-xs text-amber-800">{r.check} Still right?</p>}
        </div>
        <button type="button" className="btn btn-sm" aria-expanded={open} aria-label={`${r.time ? "Change" : "Say"} how long you've used ${r.skill}`} onClick={() => setOpen((o) => !o)}>
          {open ? "Close" : r.time ? "Change" : "Say how long"}
        </button>
      </div>
      {open && <Editor row={r} onDone={() => setOpen(false)} />}
    </li>
  );
}

/** Profile: your experience in all and with each skill, where each number is from, and your own word instead. */
export function SkillTimes({ total, skills, papers }: { total: { time: string | null; said: boolean; why: string; months: number | null }; skills: TimeRow[]; /** where the dates are: "résumé" or "profile" */ papers: string }) {
  const [all, setAll] = useState(false);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(false);
  const shown = all ? skills : skills.slice(0, FIRST);
  return (
    <>
      <div className="mt-4 rounded-xl border border-line bg-white px-3.5 py-3">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
          <div className="min-w-0 flex-1 basis-60">
            <p className="text-sm">
              <span className="font-semibold">In all</span> <span className={total.time ? "" : "text-amber-800"}>{total.time ?? `No dated role in your ${papers} yet`}</span>
            </p>
            <p className="mt-0.5 text-xs text-muted">{total.why}</p>
          </div>
          <button type="button" className="btn btn-sm" aria-expanded={editing} aria-label="Change your experience in all" onClick={() => setEditing((e) => !e)}>
            {editing ? "Close" : total.time ? "Change" : "Say how long"}
          </button>
        </div>
        {editing && <Editor row={null} total={total} onDone={() => setEditing(false)} />}
      </div>
      {skills.length > 0 && (
        <ul className="mt-1 divide-y divide-line">
          {shown.map((r) => (
            <Skill key={r.skill} r={r} />
          ))}
        </ul>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {skills.length > FIRST && (
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setAll((a) => !a)}>
            {all ? "Show fewer" : `Show all ${skills.length}`}
          </button>
        )}
        <button type="button" className="btn btn-sm" aria-expanded={adding} onClick={() => setAdding((a) => !a)}>
          <Icon name="plus" className="h-3.5 w-3.5" /> Add a skill
        </button>
      </div>
      {adding && <Editor row={null} onDone={() => setAdding(false)} />}
    </>
  );
}
