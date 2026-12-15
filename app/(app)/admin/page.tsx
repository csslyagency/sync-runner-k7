import { deleteUserAction, resetPasswordAction, setSignupsAction, setUserRoleAction, setUserStatusAction } from "@/app/actions";
import { SeatLimitForm } from "@/components/AccountForms";
import { GoogleSetup } from "@/components/GoogleSetup";
import { LocalTime, ServerButton } from "@/components/Connections";
import { Card, PageHeader } from "@/components/ui";
import { listUsers, seatLimit, signupsOpen, tursoUsage } from "@/lib/accounts";
import { googleClient, redirectUri } from "@/lib/google-auth";
import { requestOrigin } from "@/lib/origin";
import { requireAdmin } from "@/lib/session";

export const metadata = { title: "Admin" };

export const dynamic = "force-dynamic";

/** Turso's free plan, for the meter (going over blocks every database until the month resets). */
const FREE = { rowsRead: 500_000_000, rowsWritten: 10_000_000, storageBytes: 5 * 1024 ** 3, databases: 100 };

function Meter({ label, used, limit, fmt }: { label: string; used: number; limit: number; fmt: (n: number) => string }) {
  const pct = Math.min(100, Math.round((used / limit) * 100));
  const tone = pct >= 85 ? "bg-red-500" : pct >= 60 ? "bg-amber-500" : "bg-emerald-500";
  return (
    <div className="rounded-xl bg-canvas p-3">
      <div className="flex justify-between text-[12px] text-muted">
        <span>{label}</span>
        <span className="tabular-nums">{pct}%</span>
      </div>
      <p className="mt-0.5 text-sm font-medium tabular-nums">
        {fmt(used)} <span className="font-normal text-muted">of {fmt(limit)}</span>
      </p>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line">
        <div className={`h-full rounded-full ${tone}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

const num = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n));
const bytes = (n: number) => (n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(2)} GB` : `${Math.round(n / 1024 ** 2)} MB`);

export default async function AdminPage() {
  const me = await requireAdmin();
  const users = listUsers();
  const seats = seatLimit();
  const open = signupsOpen();
  const usage = await tursoUsage();
  const google = googleClient();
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
          <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <Meter label="Rows read" used={usage.rowsRead} limit={FREE.rowsRead} fmt={num} />
            <Meter label="Rows written" used={usage.rowsWritten} limit={FREE.rowsWritten} fmt={num} />
            <Meter label="Storage" used={usage.storageBytes} limit={FREE.storageBytes} fmt={bytes} />
            <Meter label="Databases" used={usage.databases} limit={FREE.databases} fmt={String} />
          </div>
        ) : (
          <p className="mt-3 text-sm text-muted">Turso didn&apos;t answer just now.</p>
        )}
      </Card>

      <Card className="overflow-hidden">
        <div className="p-5 sm:p-6">
          <h2 className="font-semibold">Accounts</h2>
          <p className="mt-1 text-sm text-muted">Each has a database of its own. A reset gives a one-time password to pass on; switching an account off signs it out everywhere.</p>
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
