import { revalidatePath } from "next/cache";
import { profileFromForm, saveBusinessProfile } from "./profile";
import { rescoreOpportunities, setOpportunityStatus, type OpportunityStatus } from "./store";

/** Freelance & Contractor actions: app/actions.ts runs them only inside such a workspace. */

export async function saveBusinessProfileAction(_prev: string | null, form: FormData): Promise<string> {
  const r = profileFromForm(form);
  if ("error" in r) return r.error;
  saveBusinessProfile(r.profile);
  rescoreOpportunities(); // ranked again by the new skills and services
  revalidatePath("/f", "layout");
  return "Saved. Proposals are written from this, and only this.";
}

const STATUSES: OpportunityStatus[] = ["new", "saved", "dismissed", "applied"];

/** Save, Not for me, Applied (by you, on the source's site), or back to the list. */
export async function setOpportunityStatusAction(id: number, status: string): Promise<void> {
  if (!Number.isInteger(id) || id <= 0 || !STATUSES.includes(status as OpportunityStatus)) return;
  setOpportunityStatus(id, status as OpportunityStatus);
  revalidatePath("/f", "layout");
}
