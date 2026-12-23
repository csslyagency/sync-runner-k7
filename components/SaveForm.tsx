"use client";

import { useState, type ComponentProps } from "react";
import { KeepForm } from "./KeepForm";
import { useAnswer } from "./press";

const SAVED = "Saved.";

type Props = Omit<ComponentProps<typeof KeepForm>, "action" | "saved"> & {
  action: (form: FormData) => Promise<unknown>;
  /** what to say when it worked; "" for nothing, when the page shows it by itself */
  done?: string;
};

/**
 * A form of a page made on the server, whose action answers nothing: it's saved, or it isn't. Which of
 * the two is said under it until something is changed again, and what was typed stays when it isn't.
 */
export function SaveForm({ action, done = SAVED, children, ...rest }: Props) {
  const [answer, send, pending] = useAnswer(async (_, form) => {
    await action(form);
    return SAVED;
  });
  const [changed, setChanged] = useState(false);
  const saved = answer === SAVED;
  const line = saved ? (changed ? "" : done) : answer;
  return (
    <KeepForm {...rest} action={send} saved={saved && !pending} onChange={() => setChanged(true)} onSubmitCapture={() => setChanged(false)}>
      {children}
      {line && !pending && (
        <p role={saved ? "status" : "alert"} className={`text-sm ${saved ? "text-emerald-700" : "text-red-700"}`}>
          {line}
        </p>
      )}
    </KeepForm>
  );
}
