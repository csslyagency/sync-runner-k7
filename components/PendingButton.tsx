"use client";

import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { Spinner } from "./ui";

/**
 * A submit button that shows the loading wheel while its form is busy, for both kinds of form:
 * a server action (React's useFormStatus) and a plain form post such as sign-in, sign-up or
 * sign-out (the page is leaving, so it stays busy until the next page arrives).
 */
export function PendingButton({
  children,
  pendingText,
  className = "btn",
  disabled,
  type = "submit",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { pendingText?: ReactNode }) {
  const { pending: actionPending } = useFormStatus();
  const [posting, setPosting] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const form = ref.current?.form;
    if (!form) return;
    // React gives forms with a server action a javascript: placeholder action; useFormStatus covers those
    const isAction = () => (form.getAttribute("action") ?? "").startsWith("javascript:");
    const onSubmit = (e: SubmitEvent) => {
      if (isAction() || e.defaultPrevented) return;
      if (e.submitter && e.submitter !== ref.current) return;
      setPosting(true);
    };
    const reset = () => setPosting(false); // back/forward cache brings the page back as it was
    form.addEventListener("submit", onSubmit);
    window.addEventListener("pageshow", reset);
    return () => {
      form.removeEventListener("submit", onSubmit);
      window.removeEventListener("pageshow", reset);
    };
  }, []);

  const busy = actionPending || posting;
  return (
    <button ref={ref} type={type} {...rest} className={className} disabled={disabled || busy} aria-busy={busy || undefined}>
      {busy && <Spinner />}
      {busy && pendingText ? pendingText : children}
    </button>
  );
}
