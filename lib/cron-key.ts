import crypto from "node:crypto";

const digest = (s: string) => crypto.createHash("sha256").update(s).digest();

/**
 * Whether a scheduler may start this: `Authorization: Bearer <one of these environment variables>`.
 * Compared in constant time. A key that isn't set opens nothing, nor does a new one under 16 characters.
 */
export function cronAllowed(req: Request, names: string[] = ["CRON_SECRET"]): boolean {
  const given = /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1]?.trim();
  if (!given) return false;
  let ok = false;
  for (const name of names) {
    const secret = process.env[name]?.trim() ?? "";
    const long = secret.length >= (name === "CRON_SECRET" ? 1 : 16); // the one in use keeps working, whatever its length
    if (long && crypto.timingSafeEqual(digest(given), digest(secret))) ok = true;
  }
  return ok;
}
