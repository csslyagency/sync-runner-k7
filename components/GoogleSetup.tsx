"use client";

import { useState } from "react";
import { removeGoogleClientAction, saveGoogleClientAction } from "@/app/actions";
import { ServerButton } from "./Connections";
import { GoogleMark } from "./GoogleButton";
import { PasswordInput } from "./PasswordInput";
import { Spinner } from "./ui";
import { useAnswer } from "./press";

/** Admin: the Google OAuth client behind "Continue with Google". */
export function GoogleSetup({ state, clientId, redirect }: { state: "off" | "admin" | "environment"; clientId: string | null; redirect: string }) {
  const [message, action, pending] = useAnswer(saveGoogleClientAction);
  const [copied, setCopied] = useState(false);
  const saved = message?.startsWith("Saved");
  const on = state !== "off" || saved;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-canvas/70 px-3.5 py-2.5 text-sm">
        {on ? (
          <span className="inline-flex items-center gap-2 font-medium text-emerald-700">
            <span className="h-2 w-2 rounded-full bg-emerald-500" /> On: the sign-in and sign-up pages show Continue with Google
          </span>
        ) : (
          <span className="inline-flex items-center gap-2 text-muted">
            <span className="h-2 w-2 rounded-full bg-stone-300" /> Off
          </span>
        )}
        {clientId && <span className="max-w-full truncate font-mono text-xs text-muted">{clientId}</span>}
      </div>

      {state === "environment" ? (
        <p className="text-sm text-muted">Set in the server&apos;s environment (GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Vercel). Change or remove it there, then redeploy.</p>
      ) : (
        <>
          <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed">
            <li>
              In{" "}
              <a className="font-medium text-brand-600 hover:underline" href="https://console.cloud.google.com/auth/overview" target="_blank" rel="noreferrer">
                Google Cloud → Google Auth Platform
              </a>{" "}
              (make a project if it asks), fill in <strong>Branding</strong> (app name ColdDoor, your email) and <strong>Audience</strong>: External. Then press{" "}
              <strong>Publish app</strong>: while it says Testing, only the test users you list there can sign in. ColdDoor asks Google only for name and email.
            </li>
            <li>
              Open{" "}
              <a className="font-medium text-brand-600 hover:underline" href="https://console.cloud.google.com/auth/clients" target="_blank" rel="noreferrer">
                Clients
              </a>{" "}
              → <strong>Create client</strong> → type <strong>Web application</strong>, name ColdDoor. Under <strong>Authorized redirect URIs</strong> add:
              <span className="mt-1.5 flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded-lg border border-line bg-canvas px-2.5 py-1.5 font-mono text-xs">{redirect}</code>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => void navigator.clipboard.writeText(redirect).then(() => (setCopied(true), setTimeout(() => setCopied(false), 1500)))}
                >
                  {copied ? "Copied" : "Copy"}
                </button>
              </span>
            </li>
            <li>Press Create, then paste the <strong>Client ID</strong> and <strong>Client secret</strong> it shows here. ColdDoor checks them with Google before saving.</li>
          </ol>

          <form action={action} className="grid max-w-xl grid-cols-1 gap-3">
            <label>
              <span className="label">Client ID</span>
              <input name="client_id" required defaultValue={clientId ?? ""} autoComplete="off" spellCheck={false} className="input font-mono text-xs" placeholder="1234567890-abc….apps.googleusercontent.com" />
            </label>
            <label>
              <span className="label">Client secret</span>
              <PasswordInput name="client_secret" required autoComplete="off" ariaLabel="Client secret" placeholder={state === "admin" ? "Saved (paste again to change)" : "GOCSPX-…"} />
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <button className="btn btn-primary" disabled={pending} aria-busy={pending || undefined}>
                {pending ? <Spinner /> : <GoogleMark className="h-4 w-4" />}
                {pending ? "Checking with Google…" : state === "admin" ? "Save new client" : "Save and turn on"}
              </button>
              {state === "admin" && (
                <ServerButton
                  action={removeGoogleClientAction}
                  label="Turn off"
                  className="btn btn-ghost text-muted"
                  confirmText="Turn off Continue with Google? People who only used Google can still get in with Forgot password."
                />
              )}
            </div>
            {message && <p className={`text-sm ${saved ? "text-emerald-700" : "text-red-700"}`}>{message}</p>}
          </form>
        </>
      )}
    </div>
  );
}
