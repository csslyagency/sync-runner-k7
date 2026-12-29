import { getFile } from "@/lib/files";
import { withUser } from "@/lib/session";
import { kindHere, tailoredFor } from "@/lib/tailored";

export const dynamic = "force-dynamic";

/** Opens the version made for one listing of this workspace: ?job= in Regular Jobs, ?work=&w= in a client-work one. */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const w = Number(q.get("w"));
  return withUser(
    async () => {
      const id = Number(q.get(kindHere() === "job" ? "job" : "work"));
      const made = Number.isInteger(id) && id > 0 ? tailoredFor(kindHere(), id) : null;
      const file = made && getFile(made.ref);
      if (!file) return new Response("There's no tailored resume for this listing just now.", { status: 404 });
      return new Response(new Uint8Array(file.bytes), {
        headers: { "Content-Type": "application/pdf", "Content-Disposition": `${q.get("save") ? "attachment" : "inline"}; filename=resume.pdf`, "Cache-Control": "no-store" },
      });
    },
    w > 0 ? { workspace: "any", page: w } : undefined,
  );
}
