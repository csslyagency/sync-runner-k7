import { deleteUserAction, resetPasswordAction, setSignupsAction, setUserRoleAction, setUserStatusAction, stopForAllAction, stopReadsAction } from "@/app/actions";
import { SeatLimitForm } from "@/components/AccountForms";
import { GoogleSetup } from "@/components/GoogleSetup";
import { LocalTime, ServerButton } from "@/components/Connections";
import { FreePlan } from "@/components/FreePlan";
import { LocalWhen } from "@/components/LocalWhen";
import { Card, PageHeader } from "@/components/ui";
import { listUsers, seatLimit, signupsOpen, tursoUsage } from "@/lib/accounts";
import { googleClient, redirectUri } from "@/lib/google-auth";
import { requestOrigin } from "@/lib/origin";
import { resetTrouble } from "@/lib/password-reset";
import { requireAdmin } from "@/lib/session";
import { planNow, readsStopped } from "@/lib/db-usage";
import { stoppedForAll } from "@/lib/stop";

export const metadata = { title: "Admin" };

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const me = await requireAdmin();
  const users = listUsers();
  const seats = seatLimit();
  const open = signupsOpen();
  const usage = await tursoUsage();
  const stopped = stoppedForAll();
  const noReads = readsStopped();
  const reads = planNow();
  const google = googleClient();
  const noCodes = resetTrouble();
  const redirect = redirectUri(await requestOrigin());
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Admin" title="Accounts and limits" subtitle="Who uses this ColdDoor, how many can join, and how much of the free database plan is used." />

      <Card className="p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="font-semibold">Sign-ups</h2>
            <p className="mt-1 text-sm text-muted">
              {users.length} of {seats} seats used. Sign-ups are <strong>{open ? "open" : "closed"}</strong>: {open ? "anyone with the link can create an account until the seats run out." : "only you can let people in (open them, or reset a password)."}
            </p>
          </div>
          <ServerButton action={setSignupsAction.bind(null, !open)} label={open ? "Close sign-ups" : "Open sign-ups"} className="btn btn-sm" />
        </div>
        <div className="mt-4">
          <SeatLimitForm seats={seats} />
        </div>
      </Card>

      <Card className={`p-5 sm:p-6 ${stopped ? "border-amber-200" : ""}`}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1 basis-72">
            <h2 className="font-semibold">Emergency stop</h2>
            <p className="mt-1 text-sm text-muted">
              {stopped ? (
                <>
                  <strong className="text-ink">Everything automatic has been stopped since <LocalWhen iso={stopped} />.</strong> Approved emails wait, in every account. Finding jobs and reading replies go on.
                </>
              ) : (
                <>
                  Stops all automatic writing, planning and sending, in every account and workspace. Emails already waiting at Google or Brevo are taken back; one that&apos;s due within a minute may still go. Finding jobs and
                  reading replies go on, and people can still send single proposals of client work themselves.
                </>
              )}
            </p>
          </div>
          <ServerButton
            action={stopForAllAction.bind(null, !stopped)}
            label={stopped ? "Let everything go on" : "Stop everything"}
            busy={stopped ? "Working…" : "Stopping, and taking emails back…"}
            className={`btn btn-sm ${stopped ? "btn-primary" : "btn-danger"}`}
            confirmText={stopped ? undefined : "Stop all automatic writing and sending, for everyone? Planned emails go back to Approved."}
          />
        </div>
      </Card>

      <Card className="p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1 basis-72">
            <h2 className="font-semibold">Database reads in the background</h2>
            <p className="mt-1 text-sm leading-relaxed text-muted">
              {noReads ? (
                <>
                  <strong className="text-ink">Stopped since <LocalWhen iso={noReads} />.</strong> No new jobs are looked for. Pages, planned emails and replies go on.
                </>
              ) : reads.level === "stop" ? (
                <>
                  <strong className="text-ink">Stopped by itself: the month&apos;s free reads are all but used.</strong> It starts again <LocalWhen iso={reads.resets} />. Pages, planned emails and replies go on.
                </>
              ) : (
                <>
                  ColdDoor shares what&apos;s left of the month&apos;s free reads over the days that are left, goes slower on a day that used its share, and stops looking for jobs by itself at 97%.
                  {reads.today && ` Today: ${(reads.today.used / 1e6).toFixed(1)} of ${(reads.today.share / 1e6).toFixed(1)} million.`} This stops it now.
                </>
              )}
            </p>
          </div>
          {(noReads || reads.level !== "stop") && (
            <ServerButton
              action={stopReadsAction.bind(null, !noReads)}
              label={noReads ? "Look for jobs again" : "Stop looking for jobs"}
              className={`btn btn-sm ${noReads ? "btn-primary" : ""}`}
              confirmText={noReads ? undefined : "Stop looking for new jobs, for everyone? Pages and planned emails go on."}
            />
          )}
        </div>
      </Card>

      <Card className="p-5 sm:p-6">
        <h2 className="font-semibold">Sign in with Google</h2>
        <p className="mt-1 text-sm text-muted">
          Adds Continue with Google to the sign-in and sign-up pages. Someone whose Gmail or Google Workspace email already has an account is signed in to it; a new email
          gets a new account under the same sign-up rules as above.
        </p>
        <div className="mt-4">
          <GoogleSetup state={google ? google.source : "off"} clientId={google?.clientId ?? null} redirect={redirect} />
        </div>
      </Card>

      <Card className="p-5 sm:p-6">
        <h2 className="font-semibold">Free database plan (Turso), this month</h2>
        <p className="mt-1 text-sm text-muted">Shared by every account. Past any limit Turso blocks every database until the month resets, so keep an eye on reads.</p>
        {usage ? (
          <FreePlan usage={usage} />
        ) : (
          <p className="mt-3 text-sm text-muted">Turso didn&apos;t answer just now.</p>
        )}
      </Card>

      <Card className="overflow-hidden">
        <div className="p-5 sm:p-6">
          <h2 className="font-semibold">Accounts</h2>
          <p className="mt-1 text-sm text-muted">Each has a database of its own. A reset gives a one-time password to pass on; switching an account off signs it out everywhere.</p>
          {noCodes && (
            <p role="status" className="mt-3 rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900">
              Someone asked for a password code <LocalTime iso={noCodes} empty="recently" /> and it couldn&apos;t be emailed. Codes go out from a connected Gmail: theirs, or yours. Check Settings, Sending email, or give
              them a one-time password here.
            </p>
          )}
        </div>
        <ul className="divide-y divide-line border-t border-line">
          {users.map((u) => (
            <li key={u.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:p-5">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">
                  {u.name} {u.id === me?.userId && <span className="text-xs font-normal text-muted">(you)</span>}
                </p>
                <p className="truncate text-sm text-muted">{u.email}</p>
                <p className="mt-1 flex flex-wrap gap-1.5 text-[12px]">
                  <span className={`chip ${u.role === "admin" ? "border-brand-200 bg-brand-50 text-brand-700" : ""}`}>{u.role === "admin" ? "Owner" : "Member"}</span>
                  <span className={`chip ${u.status === "active" ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-red-200 bg-red-50 text-red-700"}`}>
                    {u.status === "active" ? "Active" : "Switched off"}
                  </span>
                  <span className="chip">
                    Last sign-in <LocalTime iso={u.last_login_at} empty="never" />
                  </span>
                  {u.google_sub && <span className="chip">Google</span>}
                </p>
              </div>
              {u.id !== me?.userId && (
                <div className="flex flex-wrap gap-2">
                  <ServerButton action={resetPasswordAction.bind(null, u.id)} label="Reset password" className="btn btn-sm" confirmText={`Give ${u.name} a new one-time password? Their current one stops working.`} />
                  <ServerButton action={setUserRoleAction.bind(null, u.id, u.role === "admin" ? "member" : "admin")} label={u.role === "admin" ? "Make member" : "Make owner"} className="btn btn-sm btn-ghost" />
                  <ServerButton
                    action={setUserStatusAction.bind(null, u.id, u.status === "active" ? "disabled" : "active")}
                    label={u.status === "active" ? "Switch off" : "Switch on"}
                    className="btn btn-sm btn-ghost"
                  />
                  <ServerButton
                    action={deleteUserAction.bind(null, u.id)}
                    label="Delete"
                    className="btn btn-sm btn-ghost btn-danger"
                    confirmText={`Delete ${u.name}'s account and their whole database (profile, emails, keys)? This can't be undone.`}
                  />
                </div>
              )}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
