"use client";

import Link from "@/components/Link";
import { useState, useTransition } from "react";
import { settleAttemptAction } from "@/app/actions";
import type { OpenPress } from "@/lib/apply-attempts";
import { askExtension } from "./extension-bridge";
import { LocalWhen } from "./LocalWhen";
import { useRefreshSoon } from "./refresh-soon";
import { Icon, Spinner } from "./ui";
import { useHere, useWho } from "./workspace-here";
import { whyNot } from "./why-not";

/** You looked, and say whether an application arrived: it counts as applied, or it can be sent again. */
export function ArrivedButtons({ job, url, onSaid }: { job: number; url: string | null; onSaid?: (arrived: boolean) => void }) {
  const here = useHere();
  const who = useWho();
  const refreshSoon = useRefreshSoon();
  const [pending, start] = useTransition();
  const [pressed, setPressed] = useState<boolean | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const say = (arrived: boolean) => {
    setPressed(arrived);
    setProblem(null);
    start(async () => {
      try {
        await settleAttemptAction(here.id, job, arrived);
        // the extension's own list follows, and the page it opened for it closes once it arrived
        void askExtension({ type: "colddoor-said", job, workspace: here.id, arrived, who });
        onSaid?.(arrived);
        refreshSoon();
      } catch (e) {
        setProblem(whyNot(e));
      }
    });
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className="btn btn-sm btn-primary" disabled={pending} aria-busy={(pending && pressed === true) || undefined} onClick={() => say(true)}>
        {pending && pressed === true && <Spinner />}
        It arrived
      </button>
      <button type="button" className="btn btn-sm" disabled={pending} aria-busy={(pending && pressed === false) || undefined} onClick={() => say(false)}>
        {pending && pressed === false && <Spinner />}
        It didn&apos;t arrive
      </button>
      {url && (
        <a className="btn btn-sm btn-ghost" href={url} target="_blank" rel="noreferrer">
          Open the page <Icon name="external" className="h-3 w-3" />
        </a>
      )}
      {problem && (
        <p role="alert" className="w-full text-xs text-red-700">
          {problem}
        </p>
      )}
    </div>
  );
}

function Row({ p }: { p: OpenPress }) {
  const here = useHere();
  const [said, setSaid] = useState<boolean | null>(null);
  return (
    <li className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs font-medium text-muted">{p.company}</p>
        {here.id ? (
          <p className="truncate text-[15px] font-semibold">{p.title}</p>
        ) : (
          <Link href={`/jobs/${p.job}`} className="block truncate text-[15px] font-semibold hover:text-brand-700">
            {p.title}
          </Link>
        )}
        <p className="mt-0.5 text-xs text-muted">
          Submit pressed <LocalWhen iso={p.at} />
          {p.auto ? ", by the extension on its own" : ""}.{p.signs.length > 0 && ` ${p.signs.slice(0, 2).join(". ")}.`}
        </p>
      </div>
      {said === null ? (
        <ArrivedButtons job={p.job} url={p.url} onSaid={setSaid} />
      ) : (
        <p role="status" className="text-sm text-muted">
          {said ? "Counted as applied." : "Not counted. You can send it again."}
        </p>
      )}
    </li>
  );
}

/** Applications where Submit was pressed and nothing says whether they arrived. */
export function DidItArrive({ items }: { items: OpenPress[] }) {
  if (!items.length) return null;
  return (
    <section id="arrived" className="card scroll-mt-24 border-amber-200 p-5 sm:p-6">
      <h2 className="flex items-center gap-2 font-semibold">
        <Icon name="alert" className="h-4 w-4 shrink-0 text-amber-600" />
        {items.length === 1 ? "Did this application arrive?" : `Did these ${items.length} applications arrive?`}
      </h2>
      <p className="mt-1 max-w-3xl text-sm text-muted">
        Submit was pressed, and the site never said in words that it got {items.length === 1 ? "it" : "them"}. Look for a confirmation email or open the page, then say so here. Until you do, {items.length === 1 ? "it doesn't" : "they don't"} count as applied
        and {items.length === 1 ? "isn't" : "aren't"} sent again.
      </p>
      <ul className="mt-2 divide-y divide-line">
        {items.map((p) => (
          <Row key={p.job} p={p} />
        ))}
      </ul>
    </section>
  );
}
