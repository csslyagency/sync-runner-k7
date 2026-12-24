import Link from "@/components/Link";
import { REASONS, type Reason } from "@/lib/relevance/judge";

/** How the open listings came out: for you, to check first, not for you and why. */
export interface Sorted {
  fit: number;
  review: number;
  out: number;
  /** not compared yet: the next update does */
  waiting: number;
  /** why the ones left out were, most first */
  why: { code: Reason; n: number }[];
}

/** `what`: one of them ("listing"); `here`: said after it ("here"). */
export function SortedOut({ s, fit, review, out, what, here = "" }: { s: Sorted; fit: string; review: string; out: string; what: string; here?: string }) {
  const n = (x: number) => x.toLocaleString("en");
  const all = s.fit + s.review + s.out;
  if (!all && !s.waiting) return null;
  const top = s.why.slice(0, 5);
  return (
    <section className="card p-5 sm:p-6" aria-label="How they came out">
      {all > 0 && (
        <p className="text-sm">
          Of {n(all)} {what}
          {all === 1 ? "" : "s"}
          {here && ` ${here}`},{" "}
          <Link href={fit} className="font-semibold text-emerald-700 underline underline-offset-4">
            {n(s.fit)} {s.fit === 1 ? "is" : "are"} for you
          </Link>
          ,{" "}
          <Link href={review} className="font-semibold text-amber-800 underline underline-offset-4">
            {n(s.review)} to check first
          </Link>{" "}
          and{" "}
          <Link href={out} className="font-semibold text-muted underline underline-offset-4">
            {n(s.out)} {s.out === 1 ? "isn't" : "aren't"}
          </Link>
          .
        </p>
      )}
      {top.length > 0 && (
        <p className="mt-1 text-sm text-muted">
          Why not: {top.map((w) => `${REASONS[w.code].charAt(0).toLowerCase()}${REASONS[w.code].slice(1)} (${n(w.n)})`).join(", ")}
          {s.why.length > top.length ? " and others" : ""}.
        </p>
      )}
      {s.waiting > 0 && <p className="mt-1 text-sm text-muted">{n(s.waiting)} more haven&apos;t been compared yet. The next update does it, and nothing is written about them until then.</p>}
    </section>
  );
}
