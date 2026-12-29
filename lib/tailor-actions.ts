import { claudeConnected } from "./claude";
import { bases, kindHere, PER_DAY_MAX, saveTailorSettings, stateOf, tailorFor, tailorSettings, type State } from "./tailored";

/** Made, or made again, for a listing of the workspace the page belongs to. Why it couldn't be is in the state. */
export async function tailorListingAction(id: number, again: boolean): Promise<State> {
  const kind = kindHere();
  if (!Number.isInteger(id) || id < 1) throw new Error("That listing isn't here any more.");
  try {
    await tailorFor(kind, id, { again });
  } catch (err) {
    const s = stateOf(kind, id);
    return s.status === "none" || s.status === "stale" ? { ...s, status: "failed", why: err instanceof Error ? err.message : String(err) } : s;
  }
  return stateOf(kind, id);
}

export async function saveTailoringAction(_prev: string | null, form: FormData): Promise<string> {
  const was = tailorSettings();
  const auto = form.get("auto") === "on";
  const base = String(form.get("base") ?? "");
  const perDay = Number(String(form.get("perDay") ?? "").trim());
  const list = bases();
  if (base && !list.some((b) => b.id === base)) return "Pick a resume from the list. Nothing was changed.";
  if (!Number.isInteger(perDay) || perDay < 1 || perDay > PER_DAY_MAX) return `At most in 24 hours is a number from 1 to ${PER_DAY_MAX}. Nothing was changed.`;
  if (auto && !was.auto) {
    if (!claudeConnected()) return "Connect Claude first (above). Nothing was changed.";
    if (!list.length) return kindHere() === "work" ? "Add this workspace's PDF in its Settings first. Nothing was changed." : "Upload your resume on the Best fit page first. Nothing was changed.";
    if (!base && list.length > 1) return "Choose which resume to start from. Nothing was changed.";
  }
  const fallback = form.get("fallback") === "original" ? "original" : "wait";
  saveTailorSettings({ auto, base, perDay, fallback });
  return `Saved. ${auto ? `Up to ${perDay} a day are made for what you've queued. ${fallback === "wait" ? "Without one, nothing goes by itself." : "Without one, your own resume goes as it is."}` : "Only made when you press the button on a listing."}`;
}
