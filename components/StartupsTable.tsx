"use client";

import Link from "@/components/Link";
import { useMemo, useState } from "react";
import { draftAction, findEmailsAction } from "@/app/actions";
import type { EmailStatus } from "@/lib/types";
import { EmailBadge, ScoreBadge } from "./Badges";
import { RunButton } from "./RunButton";
import { Avatar, Icon } from "./ui";

export interface StartupRow {
  id: number;
  name: string;
  oneLiner: string;
  batch: string | null;
  score: number;
  ai: boolean;
  role: string;
  where: string;
  source: string;
  contact: string;
  emailStatus: EmailStatus;
  status: string;
  draftStatus: string | null;
}

/** Table on wide screens, cards on phones; selection works the same in both. */
export function StartupsTable({ rows }: { rows: StartupRow[] }) {
  const [sel, setSel] = useState<Set<number>>(new Set());
  const ids = useMemo(() => [...sel], [sel]);
  const toggle = (id: number, on: boolean) =>
    setSel((s) => {
      const n = new Set(s);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });
  const allOn = rows.length > 0 && rows.every((r) => sel.has(r.id));

  return (
    <div>
      <div className="sticky top-[57px] z-20 -mx-4 mb-3 flex flex-wrap items-center gap-2 border-y border-line bg-white/90 px-4 py-2.5 backdrop-blur sm:mx-0 sm:rounded-2xl sm:border lg:top-3">
        <label className="flex items-center gap-2 text-sm text-muted">
          <input
            type="checkbox"
            className="h-4 w-4 accent-[#5b42f3]"
            checked={allOn}
            onChange={(e) => setSel(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())}
            aria-label="Select all on this page"
          />
          {sel.size ? `${sel.size} selected` : "Select"}
        </label>
        <RunButton action={() => draftAction(ids, true)} label="Write emails" busyLabel="Writing…" primary small disabled={!sel.size} icon={<Icon name="sparkles" className="h-3.5 w-3.5" />} />
        <RunButton action={() => findEmailsAction(ids)} label="Find emails" busyLabel="Checking…" small disabled={!sel.size} />
        {sel.size > 0 && (
          <button className="btn btn-ghost btn-sm" onClick={() => setSel(new Set())}>
            Clear
          </button>
        )}
        <a className="btn btn-ghost btn-sm ml-auto" href="/api/export?type=startups">
          Export CSV
        </a>
      </div>

      {/* phones */}
      <ul className="grid grid-cols-1 gap-2 md:hidden">
        {rows.map((r) => (
          <li key={r.id} className={`card flex gap-3 p-3.5 ${r.status === "skipped" ? "opacity-50" : ""} ${sel.has(r.id) ? "ring-2 ring-brand-500" : ""}`}>
            <input type="checkbox" className="mt-1 h-4 w-4 shrink-0 accent-[#5b42f3]" checked={sel.has(r.id)} onChange={(e) => toggle(r.id, e.target.checked)} aria-label={`Select ${r.name}`} />
            <Avatar name={r.name} size={36} />
            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-2">
                <Link href={`/startups/${r.id}`} className="font-semibold leading-tight">
                  {r.name}
                </Link>
                <ScoreBadge score={r.score} ai={r.ai} size={36} />
              </div>
              <p className="mt-0.5 text-sm text-ink/80">{r.role}</p>
              <p className="mt-0.5 text-xs text-muted">
                {r.where !== "—" ? `${r.where} · ` : ""}
                {r.source}
                {r.batch ? ` · YC ${r.batch}` : ""}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <EmailBadge status={r.emailStatus} />
                {r.draftStatus && <span className="chip capitalize">{r.draftStatus}</span>}
              </div>
            </div>
          </li>
        ))}
      </ul>

      {/* wide screens */}
      <div className="card hidden overflow-x-auto md:block">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line text-[12px] uppercase tracking-wider text-faint">
            <tr>
              <th className="w-10 p-3" />
              <th className="p-3">Fit</th>
              <th className="p-3">Startup</th>
              <th className="p-3">Best role</th>
              <th className="p-3">Where</th>
              <th className="p-3">Contact</th>
              <th className="p-3">Email</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={r.id}
                className={`border-b border-line/70 last:border-0 ${r.status === "skipped" ? "opacity-50" : ""} ${sel.has(r.id) ? "bg-brand-50/60" : "hover:bg-canvas/70"}`}
              >
                <td className="p-3 align-top">
                  <input type="checkbox" className="h-4 w-4 accent-[#5b42f3]" checked={sel.has(r.id)} onChange={(e) => toggle(r.id, e.target.checked)} aria-label={`Select ${r.name}`} />
                </td>
                <td className="p-3 align-top">
                  <ScoreBadge score={r.score} ai={r.ai} size={36} />
                </td>
                <td className="max-w-[300px] p-3 align-top">
                  <div className="flex items-start gap-3">
                  <Avatar name={r.name} size={32} />
                  <div className="min-w-0">
                  <Link href={`/startups/${r.id}`} className="font-semibold hover:text-brand-700">
                    {r.name}
                  </Link>
                  {r.oneLiner && <div className="mt-0.5 line-clamp-2 text-xs text-muted">{r.oneLiner}</div>}
                  <div className="mt-0.5 text-[12px] text-faint">
                    {r.source}
                    {r.batch ? ` · YC ${r.batch}` : ""}
                  </div>
                  </div>
                  </div>
                </td>
                <td className="max-w-[240px] p-3 align-top text-ink/85">{r.role}</td>
                <td className="max-w-[170px] p-3 align-top text-xs text-muted">{r.where}</td>
                <td className="max-w-[220px] p-3 align-top">
                  <div className="truncate text-xs text-muted">{r.contact}</div>
                  <div className="mt-1">
                    <EmailBadge status={r.emailStatus} />
                  </div>
                </td>
                <td className="p-3 align-top text-xs capitalize text-muted">{r.draftStatus ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
