import { revalidatePath } from "next/cache";
import { seekerOf } from "../freelance/match";
import { whoIsLooking } from "../freelance/store";
import type { Country } from "../places";
import { whoLooks } from "../relevance/regular";
import { currentTenant } from "../tenant";
import { baseOf } from "../workspace-types";
import { KIND_CHOICES } from "./book";
import { addWatchList, markNewsSeen, removeWatchList, unwatchCompany, watchCompany, WatchError } from "./watch";

/** The buttons of the company directory, for Regular Jobs and client work alike: each keeps to its own database. */

const mine = (): { at: string; home: Country[] } => {
  const w = currentTenant()?.workspace;
  return w?.kind === "freelance" ? { at: `${baseOf(w.mode)}/companies`, home: seekerOf(whoIsLooking()).where.home } : { at: "/companies", home: whoLooks().where.home };
};
async function said(work: () => string): Promise<string> {
  try {
    const message = work();
    revalidatePath(mine().at);
    return message;
  } catch (e) {
    if (e instanceof WatchError) return e.message;
    throw e;
  }
}

export async function watchCompanyAction(key: string): Promise<string> {
  return said(() => `Watching ${watchCompany(String(key).slice(0, 200))}.`);
}

export async function unwatchCompanyAction(key: string): Promise<string> {
  return said(() => (unwatchCompany(String(key).slice(0, 200)), "Not watched any more."));
}

export async function addWatchListAction(_prev: string | null, form: FormData): Promise<string> {
  const kinds = KIND_CHOICES.map(([k]) => k).filter((k) => form.get(k) === "1");
  return said(() => addWatchList({ q: form.get("q") ?? "", hq: form.get("hq") ?? "", takes: form.get("takes") ?? "mine", kinds }, String(form.get("name") ?? ""), mine().home));
}

export async function removeWatchListAction(id: number): Promise<string> {
  return said(() => (removeWatchList(Number(id) || 0), "Removed."));
}

export async function markCompanyNewsSeenAction(): Promise<string> {
  return said(() => (markNewsSeen(), "Marked as read."));
}
