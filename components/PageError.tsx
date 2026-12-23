"use client";

import { useEffect, useTransition } from "react";
import { PageNotice } from "./PageNotice";

/**
 * What stands where a page couldn't be made (app/error.tsx, app/(app)/error.tsx). It shows no detail
 * of the error, only the code that finds it in the server's log.
 */
export function PageError({ error, retry }: { error: unknown; retry: () => void }) {
  const [pending, start] = useTransition();
  useEffect(() => console.error(error), [error]);
  const digest = (error as { digest?: unknown } | null)?.digest;
  return (
    <PageNotice
      icon="alert"
      title="This page couldn't be loaded"
      actions={
        <>
          <button type="button" className="btn btn-primary" disabled={pending} aria-busy={pending || undefined} onClick={() => start(retry)}>
            {pending && <span className="spinner" aria-hidden />}
            {pending ? "Trying…" : "Try again"}
          </button>
          {/* a full load, not a step within the app: whatever broke starts afresh */}
          <a className="btn" href="/">
            Go to the first page
          </a>
        </>
      }
      note={typeof digest === "string" && <>If it keeps happening, this code finds it in the server&apos;s log: <span className="font-mono">{digest}</span></>}
    >
      <p>Often the database was only slow to answer, and trying again is enough.</p>
      <p>If you had just pressed something, look first whether it was done before you press it again.</p>
    </PageNotice>
  );
}
