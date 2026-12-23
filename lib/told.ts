/**
 * A sentence for whoever pressed the button. In the finished app Next.js hides the text of every
 * error on its way to the browser: right for the unexpected ones, but it would hide "Connect Gemini
 * in Settings first" as well. What it passes on as it is, is a `digest` the error already has, so a
 * sentence that's meant for them travels in that. components/why-not.ts shows it; anything else that
 * was thrown stays hidden and is only found in the server's log.
 */
const MARK = "said:";

export class Told extends Error {
  readonly digest: string;
  constructor(sentence: string, options?: ErrorOptions) {
    super(sentence, options);
    this.digest = MARK + sentence;
  }
}

/** The sentence in something that was thrown, on either side; null when nobody wrote one. */
export function sentenceOf(e: unknown): string | null {
  const digest = (e as { digest?: unknown } | null | undefined)?.digest;
  return typeof digest === "string" && digest.startsWith(MARK) ? digest.slice(MARK.length) : null;
}
