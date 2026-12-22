import { revalidatePath } from "next/cache";
import { profileFromForm, saveBusinessProfile } from "./profile";

/** Freelance & Contractor actions: app/actions.ts runs them only inside such a workspace. */

export async function saveBusinessProfileAction(_prev: string | null, form: FormData): Promise<string> {
  const r = profileFromForm(form);
  if ("error" in r) return r.error;
  saveBusinessProfile(r.profile);
  revalidatePath("/f", "layout");
  return "Saved. Proposals are written from this, and only this.";
}
