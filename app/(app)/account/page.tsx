import { ChangePasswordForm } from "@/components/AccountForms";
import { Card, PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/session";

export const metadata = { title: "Account" };

export default async function AccountPage() {
  const me = await requireUser();
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Account" title={me?.name ?? "Your account"} subtitle={me?.email ?? ""} />
      <Card className="p-5 sm:p-6">
        <h2 className="font-semibold">Password</h2>
        <p className="mt-1 text-sm text-muted">Changing it signs you out on your other devices.</p>
        <div className="mt-4">
          <ChangePasswordForm />
        </div>
      </Card>
      <Card className="p-5 sm:p-6">
        <h2 className="font-semibold">Your data</h2>
        <p className="mt-1 text-sm leading-relaxed text-muted">
          Your profile, resume, emails, replies, settings and keys live in a database of your own. Nobody else using this ColdDoor can see them; keys are
          stored encrypted. Job listings are found once for everyone and copied into your database, so your matches use your profile.
        </p>
      </Card>
    </div>
  );
}
