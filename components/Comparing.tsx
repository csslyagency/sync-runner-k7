"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { Spinner } from "./ui";

/** Over every page while the jobs are compared with what was just saved: the lists come back by themselves. */
export function Comparing() {
  const router = useRouter();
  useEffect(() => {
    let n = 0;
    const timer = setInterval(() => {
      if (++n > 40) return clearInterval(timer); // after two minutes the next page you open looks
      if (!document.hidden) router.refresh();
    }, 3000);
    return () => clearInterval(timer);
  }, [router]);
  return (
    <p role="status" className="mb-4 flex items-center gap-2 rounded-xl border border-line bg-canvas px-4 py-3 text-sm text-muted">
      <Spinner /> Comparing your jobs with what you saved. The lists are back in a few seconds; nothing is sent until then.
    </p>
  );
}
