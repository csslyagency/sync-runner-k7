import { BusinessProfileForm } from "@/components/BusinessProfileForm";
import { WorkspacePage } from "@/components/WorkspacePage";
import { getBusinessProfile } from "@/lib/freelance/profile";
import { requireFreelance } from "@/lib/session";
import { MODES } from "@/lib/workspace-types";

export const metadata = { title: "Business profile" };

/** Who this workspace writes as: a contractor's own skills and experience, or a freelancer's or business's profile. */
export default async function WorkspaceProfilePage() {
  const w = (await requireFreelance()).workspace;
  return (
    <WorkspacePage w={w} title={MODES[w.mode].profile} subtitle={`What ${MODES[w.mode].pieces} and emails from this workspace are written from. Nothing outside it is used, and nothing is made up.`}>
      <BusinessProfileForm p={getBusinessProfile()} />
    </WorkspacePage>
  );
}
