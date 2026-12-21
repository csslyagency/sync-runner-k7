import Link from "@/components/Link";
import { Card, Icon, PageHeader } from "@/components/ui";
import { setupSteps } from "@/lib/onboarding";
import { requireUser } from "@/lib/session";

export const metadata = { title: "Welcome" };

/** The first page after sign-up: what to set up, in order, each with its status and its guide. */
export default async function WelcomePage() {
  const me = await requireUser();
  const steps = setupSteps();
  const done = steps.filter((x) => x.done).length;
  const left = steps.length - done;
  const next = steps.find((x) => !x.done);
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Welcome"
        title={`Hi ${(me?.name ?? "there").trim().split(" ")[0] || "there"}, let's set you up`}
        subtitle={left ? `${left} step${left === 1 ? "" : "s"} left, about 20 minutes in all. Each opens the page where it's done, with a guide beside it.` : "All set: ColdDoor now works for you every day."}
        actions={
          left ? (
            next && (
              <Link href={next.href} className="btn btn-primary">
                Next: {next.title} <Icon name="chevron" className="h-3.5 w-3.5" />
              </Link>
            )
          ) : (
            <Link href="/dashboard" className="btn btn-primary">
              Open your dashboard <Icon name="chevron" className="h-3.5 w-3.5" />
            </Link>
          )
        }
      />
      <div>
        <div className="flex items-center justify-between text-xs text-muted">
          <span>
            {done} of {steps.length} done
          </span>
          <span className="tabular-nums">{Math.round((done / steps.length) * 100)}%</span>
        </div>
        <div className="mt-1.5 h-2 rounded-full bg-[#e8e4ff]" role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={done}>
          <div className="h-2 rounded-full bg-brand-600 transition-all" style={{ width: `${(done / steps.length) * 100}%` }} />
        </div>
      </div>
      <Card className="divide-y divide-line">
        {steps.map((x, i) => (
          <div key={x.key} className="flex items-start gap-4 p-4 transition-colors hover:bg-canvas/70 sm:p-5">
            <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-sm font-bold ${x.done ? "bg-emerald-100 text-emerald-700" : "bg-brand-50 text-brand-700"}`}>
              {x.done ? <Icon name="check" className="h-4 w-4" /> : i + 1}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{x.title}</span>
              <span className="mt-0.5 block text-sm text-muted">{x.body}</span>
              <span className="mt-2 flex flex-wrap gap-2">
                <Link href={x.href} className={`btn btn-sm ${x.done || x.key !== next?.key ? "" : "btn-primary"}`}>
                  {x.done ? "Change" : "Set up"}
                </Link>
                <Link href={x.guide} className="btn btn-sm btn-ghost">
                  <Icon name="book" className="h-3.5 w-3.5" /> Guide
                </Link>
              </span>
            </span>
          </div>
        ))}
      </Card>
    </div>
  );
}
