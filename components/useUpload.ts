"use client";

import { useState, type FormEvent } from "react";
import { useAnswer } from "./press";

/**
 * An upload form's action and what it answered. A file over `maxMb` is refused here, before it's sent:
 * Vercel would turn it away with an error page of its own.
 */
export function useUpload(run: (prev: string | null, form: FormData) => Promise<string>, maxMb: number) {
  const [said, action, pending] = useAnswer(run);
  const [big, setBig] = useState<string | null>(null);
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    const file = new FormData(e.currentTarget).get("file");
    const over = file instanceof File && file.size > maxMb * 1024 * 1024;
    setBig(over ? `That PDF is over ${maxMb} MB. Choose a smaller one.` : null);
    if (over) e.preventDefault();
  };
  return { message: big ?? said, action, pending, onSubmit };
}
