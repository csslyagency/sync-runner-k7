"use client";

import { startTransition, useEffect, useRef, type ComponentProps } from "react";

type Props = Omit<ComponentProps<"form">, "action" | "onSubmit"> & {
  action: (form: FormData) => void;
  /** the answer says it was saved, and nothing is on its way: the fields then show what was saved */
  saved?: boolean;
};

/**
 * A form that keeps what you typed when the answer is "that doesn't look right". React empties a
 * form as soon as its action has ended, whatever it answered, so a mistyped email in a long profile
 * would take everything else typed with it. Without JavaScript it's sent as any other form.
 *
 * Its tick boxes and radio buttons use defaultChecked, never checked, and its lists are
 * components/Select: a reset puts the others back to what they were when the page opened while React
 * still thinks otherwise, and the next save would send the old choice. When the page has to know
 * what's picked, keep it in state from onChange and drop it in onReset (AutomationForm does).
 * tests/forms.test.ts looks after this.
 */
export function KeepForm({ action, saved = false, ref, children, ...rest }: Props) {
  const own = useRef<HTMLFormElement | null>(null);
  const sent = useRef(false);
  useEffect(() => {
    if (!saved || !sent.current) return;
    sent.current = false;
    own.current?.reset();
  });
  return (
    <form
      {...rest}
      ref={(el) => {
        own.current = el;
        if (typeof ref === "function") ref(el);
        else if (ref) ref.current = el;
      }}
      action={action}
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
        sent.current = true;
        startTransition(() => action(form));
      }}
    >
      {children}
    </form>
  );
}
