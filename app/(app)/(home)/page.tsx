import { FilterForm } from "@/components/FilterForm";
import Link from "@/components/Link";
import { aiScoreAction, draftTopAction, findEmailsAction, refreshStartupsAction } from "@/app/actions";
import { MatchCard } from "@/components/MatchCard";
import { RunButton } from "@/components/RunButton";
import { EmptyState, Icon, Pills } from "@/components/ui";
import { aiReady } from "@/lib/ai";
import { isHosted } from "@/lib/hosted";
import { dailyAllowance } from "@/lib/mailer";
import { getProfile } from "@/lib/profile";
import { matches, stats, type MatchFilter } from "@/lib/queries";
import { requireUser } from "@/lib/session";

export const metadata = { title: "Matches" };

const FILTERS: { key: MatchFilter; label: string }[] = [
  { key: "best", label: "Best matches" },
  { key: "new", label: "New today" },
  { key: "email", label: "Email known" },
  { key: "remote", label: "Remote · India OK" },
  { key: "india", label: "India / APAC" },
  { key: "visa", label: "Visa / relocation" },
  { key: "yc", label: "YC" },
  { key: "hn", label: "Hacker News" },
  { key: "boards", label: "Remote boards" },
  { key: "companyboards", label: "Careers pages" },
  { key: "funded", label: "Recently funded" },
  { key: "all", label: "Everything" },
];

function timeAgo(iso: string | null): string {
  if (!iso) return "never";
  const m = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (m < 60) return `${m} min ago`;
  if (m < 48 * 60) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} days ago`;
}

export default async function Home({ searchParams }: { searchParams: Promise<{ f?: string; q?: string }> }) {
  const me = await requireUser(); // this person's own data only
  const sp = await searchParams;
  const filter = (FILTERS.find((f) => f.key === sp.f)?.key ?? "best") as MatchFilter;
  const profile = getProfile();
  const st = stats();
  const ai = aiReady();
  const list = matches(filter, 40, sp.q ?? "");
  const a = profile.analysis;
  const allowance = dailyAllowance();
  const toReview = (st.drafts.draft ?? 0) + (st.drafts.failed ?? 0);
  const sentTotal = (st.drafts.sent ?? 0) + (st.drafts.scheduled ?? 0) + (st.drafts.replied ?? 0) + (st.drafts.interview ?? 0) + (st.drafts.closed ?? 0);
  const q = sp.q ? `&q=${encodeURIComponent(sp.q)}` : "";

  return (
    <div className="space-y-6">
      <section className="hero rise p-5 sm:p-8">
        <div className="relative z-10">
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-white/60">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-2.5 py-1">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
              Refreshed {timeAgo(st.lastRefresh)}
            </span>
            <span>{st.companies.toLocaleString()} hiring startups · {st.jobs.toLocaleString()} live roles</span>
          </div>
          <h1 className="mt-4 max-w-2xl text-[28px] font-semibold leading-[1.1] tracking-tight sm:text-[40px]">
            {(profile.name || me?.name) ? `Hi ${(profile.name || me?.name || "").trim().split(" ")[0]}, ` : ""}
            <span className="bg-gradient-to-r from-[#fff] via-[#d9d2ff] to-[#a5f3fc] bg-clip-text text-transparent">here&apos;s who&apos;s hiring today</span>
          </h1>
          <p className="mt-3 max-w-xl text-[16px] leading-relaxed text-white/70">
            Startups and companies hiring now, ranked against your profile, with the founder to write to.{" "}
            <strong className="font-semibold text-white">{st.newToday} have new openings today.</strong>
          </p>

          <div className="mt-6 grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
            {[
              { label: "Live roles", value: st.jobs.toLocaleString(), hint: "Browse every role", href: "/jobs" },
              { label: "New today", value: st.newToday.toLocaleString(), hint: "Fresh openings", href: "/?f=new" },
              { label: "Founder emails", value: st.reachable.toLocaleString(), hint: st.guessed ? `+${st.guessed} guessed` : "Known addresses", href: "/?f=email" },
              { label: "To review", value: toReview.toLocaleString(), hint: `${allowance.left} of ${allowance.cap} sends left today`, href: "/outbox" },
            ].map((t) => (
              <Link
                key={t.label}
                href={t.href}
                className="group rounded-2xl border border-white/10 bg-white/[0.06] p-3.5 transition hover:border-white/20 hover:bg-white/[0.1] sm:p-4"
              >
                <p className="text-xs font-medium text-white/60">{t.label}</p>
                <p className="mt-1.5 text-2xl font-semibold leading-none tracking-tight tabular-nums sm:text-[28px]">{t.value}</p>
                <p className="mt-1.5 text-pretty text-[12px] leading-snug text-white/65 group-hover:text-white/80">{t.hint}&nbsp;→</p>
              </Link>
            ))}
          </div>

          <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-start">
            <RunButton
              action={draftTopAction.bind(null, 20)}
              label="Write emails for the top 20"
              busyLabel="Writing drafts…"
              variant="light"
              stretch
              icon={<Icon name="sparkles" className="h-4 w-4 text-brand-600" />}
              title={ai ? "Gemini writes one personal email per startup" : "Connect Gemini in Settings for personal emails; until then drafts use a template"}
            />
            <RunButton
              action={aiScoreAction.bind(null, 60)}
              label="Rank top 60 with Gemini"
              busyLabel="Gemini is reading posts…"
              disabled={!ai}
              variant="glass"
              stretch
              icon={<Icon name="target" />}
              title={ai ? "Gemini reads each post against your profile" : "Connect Gemini in Settings first"}
            />
            <RunButton action={findEmailsAction.bind(null, undefined)} label="Find founder emails" busyLabel="Checking sites…" variant="glass" stretch icon={<Icon name="mail" />} />
            {!isHosted() && (
              <RunButton
                action={refreshStartupsAction.bind(null, ["hn", "yc", "boards", "ats", "apis"])}
                label="Refresh now"
                busyLabel="Pulling fresh posts (about 20 min)…"
                variant="glass"
                stretch
                icon={<Icon name="refresh" />}
                title="Hacker News, YC, careers pages, remote boards and job APIs, then an email search. Runs by itself every morning."
              />
            )}
          </div>
          {!ai && (
            <Link href="/settings#connections" className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-[#c4b8ff] hover:text-white">
              Connect Gemini (free) for personal emails <Icon name="chevron" className="h-4 w-4" />
            </Link>
          )}
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <section className="min-w-0 space-y-4">
          <div className="flex flex-col gap-3">
            <FilterForm action="/" className="relative">
              <input type="hidden" name="f" value={filter} />
              <Icon name="search" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
              <input name="q" type="search" aria-label="Search companies, roles and stack" defaultValue={sp.q ?? ""} placeholder="Search companies, roles, stack…" className="input pl-10" />
            </FilterForm>
            <Pills items={FILTERS.map((f) => ({ key: f.key, label: f.label, href: `/?f=${f.key}${q}` }))} active={filter} />
          </div>

          {list.length === 0 ? (
            <EmptyState icon="search" title="Nothing here yet">
              Try another filter, or wait for the morning refresh to bring in new posts.
            </EmptyState>
          ) : (
            <div className="grid grid-cols-1 gap-3">
              {list.map((m, i) => (
                <MatchCard key={m.company.id} m={m} rank={i + 1} />
              ))}
            </div>
          )}
          {list.length >= 40 && (
            <p className="text-center text-sm text-muted">
              Showing the top 40.{" "}
              <Link className="font-medium text-brand-600 hover:underline" href="/startups">
                See every startup
              </Link>
            </p>
          )}
        </section>

        <aside className="space-y-4">
          <div className="card overflow-hidden">
            <div className="bg-gradient-to-br from-brand-600 to-brand-900 p-5 text-white">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium uppercase tracking-wider text-white/85">Your outreach</p>
                <Icon name="send" className="h-4 w-4 text-white/70" />
              </div>
              <p className="mt-2 text-3xl font-semibold tabular-nums">{sentTotal}</p>
              <p className="text-sm text-white/85">
                emails sent · {(st.drafts.replied ?? 0) + (st.drafts.interview ?? 0)} replies · {st.drafts.interview ?? 0} interviews
              </p>
            </div>
            <div className="grid grid-cols-3 divide-x divide-line border-b border-line text-center">
              {[
                ["To review", toReview],
                ["Approved", st.drafts.approved ?? 0],
                ["Scheduled", st.drafts.scheduled ?? 0],
              ].map(([k, v]) => (
                <div key={String(k)} className="p-3">
                  <p className="text-lg font-semibold tabular-nums">{v}</p>
                  <p className="text-[12px] text-muted">{k}</p>
                </div>
              ))}
            </div>
            <div className="p-4">
              <Link href="/outbox" className="btn btn-primary w-full">
                Review and send <Icon name="chevron" className="h-4 w-4" />
              </Link>
            </div>
          </div>

          <div className="card p-5 sm:p-6">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold">{profile.name || "Your profile"}</h2>
              <Link href="/profile" className="text-xs font-medium text-brand-600 hover:underline">
                Edit
              </Link>
            </div>
            {profile.headline && <p className="mt-1 text-xs leading-relaxed text-muted">{profile.headline}</p>}
            {a ? (
              <div className="mt-4 space-y-3 text-sm">
                <p className="leading-relaxed text-ink/90">{a.summary}</p>
                <ul className="space-y-1.5">
                  {a.strengths.slice(0, 3).map((s) => (
                    <li key={s} className="flex gap-2 text-ink/80">
                      <Icon name="check" className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
                      <span>{s}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="mt-3 text-sm text-muted">Your read-out appears here once Gemini has read your profile (Profile → Write my read-out).</p>
            )}
          </div>

          <Link href="/daily" className="card card-hover flex items-center gap-3 p-4 sm:p-5">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-amber-50 text-amber-600">
              <Icon name="search" className="h-5 w-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold">Daily searches</span>
              <span className="block text-xs text-muted">LinkedIn, Naukri, Wellfound: one tap, newest first</span>
            </span>
            <Icon name="chevron" className="h-4 w-4 text-faint" />
          </Link>

          <p className="px-1 text-xs leading-relaxed text-faint">
            Sources: Hacker News &ldquo;Who is hiring?&rdquo;, YC startups&apos; job ads there, companies&apos; own careers pages and remote boards. No LinkedIn scraping. Nothing is
            sent until you approve it, or until you switch on automatic sending in Settings.
          </p>
        </aside>
      </div>
    </div>
  );
}
