import { isReason, type Reason } from "./judge";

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

/** Counts by decision and reason, put together for the line at the top of a page. `no`, `yes` and `check` are what client work calls them. */
export function sortedFrom(rows: { verdict: string | null; code: string | null; n: number }[]): Sorted {
  const s: Sorted = { fit: 0, review: 0, out: 0, waiting: 0, why: [] };
  const why = new Map<Reason, number>();
  for (const { verdict, code, n } of rows) {
    if (verdict === "fit" || verdict === "yes") s.fit += Number(n);
    else if (verdict === "review" || verdict === "check") s.review += Number(n);
    else if (verdict === "out" || verdict === "no") {
      s.out += Number(n);
      if (isReason(code)) why.set(code, (why.get(code) ?? 0) + Number(n));
    } else s.waiting += Number(n);
  }
  s.why = [...why].map(([code, n]) => ({ code, n })).sort((a, b) => b.n - a.n);
  return s;
}
