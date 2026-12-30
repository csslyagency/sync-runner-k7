"use client";

import { useEffect, useTransition } from "react";
import { sentenceOf } from "@/lib/told";
import { PageNotice } from "./PageNotice";

/** The first of next month, midnight UTC, on this person's own clock. */
function nextMonth(): string {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)).toLocaleString(undefined, { day: "numeric", month: "long", hour: "numeric", minute: "2-digit" });
}

/**
 * What stands where a page couldn't be made (app/error.tsx, app/(app)/error.tsx). It shows no detail
 * of the error, only the code that finds it in the server's log; or the app's own sentence, when a
 * button on the page was refused for a reason they can do something about (lib/told.ts).
 */
export function PageError({ error, retry }: { error: unknown; retry: () => void }) {
  const [pending, start] = useTransition();
  useEffect(() => console.error(error), [error]);
  const digest = (error as { digest?: unknown } | null)?.digest;
  const sentence = sentenceOf(error);
  const full = digest === "database-limit"; // lib/db.ts LIMIT_CODE
  return (
    <PageNotice
      icon="alert"
      title={sentence ? "That didn't work" : full ? "The database plan is used up for this month" : "This page couldn't be loaded"}
      actions={
        <>
          <button type="button" className="btn btn-primary" disabled={pending} aria-busy={pending || undefined} onClick={() => start(retry)}>
            {pending && <span className="spinner" aria-hidden />}
            {pending ? "Loading…" : sentence ? "Back to the page" : "Try again"}
          </button>
          {/* a full load, not a step within the app: whatever broke starts afresh */}
          <a className="btn" href="/">
            Go to the first page
          </a>
        </>
      }
      note={!sentence && !full && typeof digest === "string" && <>If it keeps happening, this code finds it in the server&apos;s log: <span className="font-mono">{digest}</span></>}
    >
      {sentence ? (
        <p>{sentence}</p>
      ) : full ? (
        <>
          <p>The free database plan has a limit of rows it reads each month. It&apos;s reached, so nothing can be shown until the count starts again on {nextMonth()}, or the plan is upgraded.</p>
          <p>Nothing is lost. Emails already waiting at Google still go out at their times.</p>
        </>
      ) : (
        <>
          <p>Often the database was only slow to answer, and trying again is enough.</p>
          <p>If you had just pressed something, look first whether it was done before you press it again.</p>
        </>
      )}
    </PageNotice>
  );
}
