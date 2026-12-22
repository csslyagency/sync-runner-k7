import { BusinessProfileForm } from "@/components/BusinessProfileForm";
import { PageHeader } from "@/components/ui";
import { getBusinessProfile } from "@/lib/freelance/profile";
import { requireFreelance } from "@/lib/session";

export const metadata = { title: "Business profile" };

export default async function BusinessProfilePage() {
  await requireFreelance();
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Freelance & Contractor"
        title="Business profile"
        subtitle="What proposals and client emails from this workspace are written from. Nothing outside it is used, and nothing is made up."
      />
      <BusinessProfileForm p={getBusinessProfile()} />
    </div>
  );
}
