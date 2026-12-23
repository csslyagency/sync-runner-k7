"use client";

import { useActionState, useTransition } from "react";
import { whyNot } from "./why-not";

/**
 * Presses and forms whose answer may never come: the line is down, the server is busy, ColdDoor was
 * updated while the page was open. React then puts the error page in place of the whole page, and what
 * was typed is gone. With these two the page stays as it was and one sentence says why
 * (tests/forms.test.ts keeps every button and form on them).
 */

/** Said over the page (components/Problem.tsx), for a press with no place of its own for a sentence. null takes it away. */
export const tellProblem = (sentence: string | null) => void window.dispatchEvent(new CustomEvent("colddoor-problem", { detail: sentence }));

/** useTransition for a press that saves something. `undo` puts back what was shown before; `say` is where the sentence goes. */
export function usePress(say: (sentence: string | null) => void = tellProblem) {
  const [pending, start] = useTransition();
  const press = (save: () => Promise<unknown>, undo?: () => void) => {
    say(null);
    start(async () => {
      try {
        await save();
      } catch (e) {
        const why = whyNot(e);
        undo?.();
        say(why);
      }
    });
  };
  return [pending, press] as const;
}

/** useActionState for a form that's answered with a sentence. */
export function useAnswer(ask: (was: string | null, form: FormData) => Promise<string | null>) {
  return useActionState(async (was: string | null, form: FormData): Promise<string | null> => {
    try {
      return await ask(was, form);
    } catch (e) {
      return whyNot(e);
    }
  }, null);
}
