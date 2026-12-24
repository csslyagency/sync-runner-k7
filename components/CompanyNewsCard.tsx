import Link from "@/components/Link";
import { unseenNews } from "@/lib/companies/watch";

/** On an overview: there's news from companies you watch. Nothing when there's none. */
export function CompanyNewsCard({ href }: { href: string }) {
  const n = unseenNews();
  if (!n) return null;
  return (
    <section className="card flex flex-wrap items-center gap-x-4 gap-y-3 p-5">
      <div className="min-w-0 flex-1 basis-72">
        <h2 className="font-semibold">Companies you watch</h2>
        <p className="mt-1 text-sm text-muted">{n === 1 ? "One thing is new" : `${n} things are new`}: roles for you, or what a company says about hiring abroad.</p>
      </div>
      <Link href={href} className="btn btn-sm btn-primary">
        See {n === 1 ? "it" : "them"}
      </Link>
    </section>
  );
}
