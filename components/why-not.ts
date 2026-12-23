import { unstable_rethrow } from "next/navigation";
import { sentenceOf } from "@/lib/told";

/**
 * What to say when a button's work didn't go through. The app's own sentence when there is one
 * (lib/told.ts); a button that leads to another page isn't stopped here.
 */
export function whyNot(e: unknown): string {
  unstable_rethrow(e);
  const sentence = sentenceOf(e);
  if (sentence) return sentence;
  const { name, message } = (e ?? {}) as { name?: string; message?: string };
  if (name === "UnrecognizedActionError") return "ColdDoor was updated after this page was opened. Reload the page, then try again.";
  if (name === "TypeError" && /fetch|network|load failed/i.test(message ?? "")) return "ColdDoor couldn't be reached. Look whether you're online, then try again.";
  return "That didn't work. Look whether it was done before you try again.";
}
