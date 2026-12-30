import { getFile } from "@/lib/files";
import { withUser } from "@/lib/session";
import { keptFile, kindHere, tailoredFor } from "@/lib/tailored";

export const dynamic = "force-dynamic";

/** Opens the version made for one listing of this workspace: ?job= in Regular Jobs, ?work=&w= in a client-work one; ?made= one of those kept from before. */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const w = Number(q.get("w"));
  return withUser(
    async () => {
      // one made earlier, by its own number: also when the listing or your résumé changed since
      const made1 = Number(q.get("made"));
      const id = Number(q.get(kindHere() === "job" ? "job" : "work"));
      const made = Number.isInteger(id) && id > 0 ? tailoredFor(kindHere(), id) : null;
      const ref = Number.isInteger(made1) && made1 > 0 ? keptFile(made1) : made?.ref;
      const file = ref ? getFile(ref) : null;
      if (!file) return new Response("There's no tailored resume for this listing just now.", { status: 404 });
      return new Response(new Uint8Array(file.bytes), {
        headers: { "Content-Type": "application/pdf", "Content-Disposition": `${q.get("save") ? "attachment" : "inline"}; filename=resume.pdf`, "Cache-Control": "no-store" },
      });
    },
    w > 0 ? { workspace: "any", page: w } : undefined,
  );
}
