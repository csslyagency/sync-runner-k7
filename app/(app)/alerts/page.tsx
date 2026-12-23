import { checkAlertsNowAction, removeWatchAction } from "@/app/actions";
import { AlertFilters, TelegramConnect, WatchAdd } from "@/components/AlertsForms";
import { LocalTime, ServerButton } from "@/components/Connections";
import { Card, PageHeader } from "@/components/ui";
import { alertPrefs, boardKey, listWatched, providerName, recentAlerts, telegramStatus, type WatchedBoard } from "@/lib/alerts";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";

export const metadata = { title: "Job alerts" };

export const dynamic = "force-dynamic";

/** The board's own page, to check it's the right company. */
function boardUrl(b: WatchedBoard): string | null {
  const s = encodeURIComponent(b.slug);
  switch (b.provider) {
    case "greenhouse":
      return `https://job-boards.greenhouse.io/${s}`;
    case "lever":
      return `https://jobs.lever.co/${s}`;
    case "ashby":
      return `https://jobs.ashbyhq.com/${s}`;
    case "workable":
      return `https://apply.workable.com/${s}`;
    case "workday": {
      const [tenant, shard, site] = b.slug.split("|");
      return tenant && shard && site ? `https://${tenant}.${shard}.myworkdayjobs.com/${site}` : b.url;
    }
    default:
      return b.url;
  }
}

export default async function AlertsPage() {
  await requireUser();
  const prefs = alertPrefs();
  const tg = telegramStatus();
  const watched = listWatched();
  const recent = recentAlerts(20);
  const keys = watched.map(boardKey);
  const open = new Map(
    keys.length
      ? (
          db()
            .prepare(`SELECT board, COUNT(*) AS n FROM jobs WHERE closed_at IS NULL AND board IN (${keys.map(() => "?").join(",")}) GROUP BY board`)
            .all(...keys) as { board: string; n: number }[]
        ).map((r) => [r.board, r.n])
      : [],
  );
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Job alerts"
        title="New roles, straight to your phone"
        subtitle="ColdDoor watches the companies you pick (and, if you like, everywhere it looks) all day, and sends each new role that fits your filters to Telegram, once."
        actions={<ServerButton action={checkAlertsNowAction} label="Check now" className="btn btn-primary" busy="Checking…" />}
      />

      <Card className="p-5 sm:p-6">
        <h2 className="font-semibold">Telegram</h2>
        <p className="mt-1 text-sm text-muted">Alerts arrive as messages from a bot of your own: free, and about two minutes to set up.</p>
        <div className="mt-4">
          <TelegramConnect connected={tg.connected} bot={tg.bot} />
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="p-5 sm:p-6">
          <h2 className="font-semibold">Companies you watch</h2>
          <p className="mt-1 text-sm text-muted">
            Paste a careers page or job board link, or type the company&apos;s name: ColdDoor finds its board on Greenhouse, Lever, Ashby, Workday, Workable and
            more. Their software roles in India, remote or with visa help are checked each time it looks for jobs.
          </p>
          <div className="mt-4">
            <WatchAdd />
          </div>
        </div>
        {watched.length > 0 && (
          <ul className="divide-y divide-line border-t border-line">
            {watched.map((w) => {
              const url = boardUrl(w);
              const roles = open.get(boardKey(w)) ?? 0;
              return (
                <li key={w.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:px-6">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{w.name ?? w.slug}</p>
                    <p className="mt-0.5 flex flex-wrap gap-x-2 text-[13px] text-muted">
                      {url ? (
                        <a href={url} target="_blank" rel="noreferrer" className="text-brand-600 hover:underline">
                          {providerName(w.provider)} board
                        </a>
                      ) : (
                        <span>{providerName(w.provider)} board</span>
                      )}
                      <span>· {roles} open role{roles === 1 ? "" : "s"} that fit</span>
                      <span>
                        · checked <LocalTime iso={w.checked_at} empty="not yet" />
                      </span>
                      {w.fails > 0 && <span className="text-amber-700">· didn&apos;t answer the last {w.fails === 1 ? "time" : `${w.fails} times`}</span>}
                    </p>
                  </div>
                  <ServerButton action={removeWatchAction.bind(null, w.id)} label="Remove" className="btn btn-sm btn-ghost text-muted" confirmText={`Stop watching ${w.name ?? w.slug}?`} />
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Card className="p-5 sm:p-6">
        <h2 className="font-semibold">Filters</h2>
        <p className="mt-1 text-sm text-muted">Which new roles become alerts. The same role in several cities is sent once, with all its places.</p>
        <div className="mt-4">
          <AlertFilters prefs={prefs} />
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="p-5 sm:p-6">
          <h2 className="font-semibold">Recent alerts</h2>
          {!recent.length && <p className="mt-1 text-sm text-muted">None yet. They show up here as they&apos;re sent.</p>}
        </div>
        {recent.length > 0 && (
          <ul className="divide-y divide-line border-t border-line">
            {recent.map((a) => (
              <li key={a.job_id} className="flex flex-col gap-1 px-5 py-3 sm:flex-row sm:items-center sm:px-6">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">
                    {a.company} · <span className="font-normal">{a.title}</span>
                  </p>
                  <p className="text-[12px] text-muted">
                    Sent <LocalTime iso={a.sent_at} />
                  </p>
                </div>
                <div className="flex gap-3 text-[13px]">
                  <a href={`/jobs/${a.job_id}`} className="font-medium text-brand-600 hover:underline">
                    Open
                  </a>
                  {a.apply && (
                    <a href={a.apply} target="_blank" rel="noreferrer" className="font-medium text-brand-600 hover:underline">
                      Apply
                    </a>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
