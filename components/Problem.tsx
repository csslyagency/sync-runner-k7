"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Icon } from "./ui";

/** What a press couldn't do (tellProblem in components/press.tsx), over whatever part of the page is on screen. It stays until it's closed, the next press, or another page. */
export function Problem() {
  const path = usePathname();
  const [at, setAt] = useState(path);
  const [said, setSaid] = useState<string | null>(null);
  if (at !== path) {
    setAt(path);
    setSaid(null);
  }
  useEffect(() => {
    const hear = (e: Event) => setSaid((e as CustomEvent<string | null>).detail);
    window.addEventListener("colddoor-problem", hear);
    return () => window.removeEventListener("colddoor-problem", hear);
  }, []);
  return (
    <div role="alert" className="pointer-events-none fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+5.75rem)] z-50 flex justify-center lg:bottom-6 lg:left-[280px]">
      {said && (
        <div className="pointer-events-auto flex max-w-xl items-center gap-3 rounded-2xl border border-red-200 bg-white px-4 py-3 text-sm text-ink shadow-[0_16px_40px_-12px_rgba(18,17,26,0.35)]">
          <Icon name="alert" className="h-5 w-5 shrink-0 text-red-700" />
          <p>{said}</p>
          <button type="button" className="btn btn-sm shrink-0" onClick={() => setSaid(null)}>
            Close
          </button>
        </div>
      )}
    </div>
  );
}
