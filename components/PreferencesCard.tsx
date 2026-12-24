import Link from "@/components/Link";
import { Icon } from "@/components/ui";

/** The way from Settings to what decides which listings are for you. */
export function PreferencesCard({ href, said, of }: { href: string; said: string; of: { fit: number; review: number; out: number } }) {
  const n = (x: number) => x.toLocaleString("en");
  return (
    <section id="preferences" className="card scroll-mt-24 flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
      <div className="min-w-0">
        <h2 className="font-semibold">Opportunity preferences</h2>
        <p className="mt-1 text-sm text-muted">
          {said || "Which work is yours, where you may take it, on what terms, and what to leave out."}
          {of.fit + of.review + of.out > 0 && ` Now: ${n(of.fit)} for you, ${n(of.review)} to check first, ${n(of.out)} not.`}
        </p>
      </div>
      <Link href={href} className="btn shrink-0">
        <Icon name="sliders" className="h-4 w-4" /> Open
      </Link>
    </section>
  );
}
