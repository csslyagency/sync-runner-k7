import fs from "node:fs";
import path from "node:path";

/** `.env.local` for the scripts, as Next.js reads it for the app; anything already set stays as it is. */
export function loadEnv(): void {
  const file = path.join(process.cwd(), ".env.local");
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && !line.trim().startsWith("#") && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

/** The end of a script that failed: one line without addresses (the run log is public). */
export function failed(err: unknown): never {
  console.error(err instanceof Error ? err.message.replace(/[^\s@]+@[^\s@]+/g, "(email)").slice(0, 300) : "failed");
  process.exit(1);
}
