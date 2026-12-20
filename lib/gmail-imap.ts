import { ImapFlow } from "imapflow";
import { gmailAddress, gmailPassword } from "./gmail-account";

/**
 * Signing in to your Gmail over IMAP (with the app password from Settings), shared by the reply
 * reader (lib/gmail.ts) and the repeat check (lib/repeat-guard.ts). Everything here is read-only.
 */

export class GmailError extends Error {}

/** Google's answers, in words that say what to do. */
export function explainGmailError(err: unknown): string {
  const e = err as { message?: string; responseText?: string; code?: string; authenticationFailed?: boolean };
  const said = `${e?.responseText ?? ""} ${e?.message ?? ""}`.replace(/\s+/g, " ").trim();
  if (/application-specific password required/i.test(said))
    return "Gmail wants an app password here, not your Google password. Create one at myaccount.google.com/apppasswords and paste that.";
  if (e?.authenticationFailed || /AUTHENTICATIONFAILED|invalid credentials|username and password not accepted/i.test(said))
    return "Gmail didn't accept that address and app password. Check the address, then create a new app password at myaccount.google.com/apppasswords (it's 16 letters; spaces don't matter).";
  if (/web login required|log ?in via your web browser|WEBALERT/i.test(said))
    return "Google wants you to confirm this sign-in once: open Gmail in your browser, check for a security alert and confirm it's you, then try again.";
  if (/ENOTFOUND|ETIMEDOUT|ECONNREFUSED|ECONNRESET|EAI_AGAIN|timed? ?out/i.test(said)) return "Couldn't reach Gmail (network). Try again in a minute.";
  return `Gmail said: ${said.slice(0, 180) || "unknown error"}`;
}

export async function withGmail<T>(fn: (c: ImapFlow) => Promise<T>, creds?: { address: string; password: string }): Promise<T> {
  const user = creds?.address ?? gmailAddress();
  const pass = (creds?.password ?? gmailPassword() ?? "").replace(/\s+/g, "");
  if (!user || !pass) throw new GmailError("Connect Gmail in Settings first.");
  const port = Number(process.env.GMAIL_IMAP_PORT || 993); // tests point these at a local stand-in
  const client = new ImapFlow({
    host: process.env.GMAIL_IMAP_HOST || "imap.gmail.com",
    port,
    secure: port === 993,
    auth: { user, pass },
    logger: false,
    disableAutoIdle: true,
    connectionTimeout: 20_000,
    greetingTimeout: 15_000,
    socketTimeout: 60_000,
  });
  client.on("error", () => undefined); // a dropped socket surfaces through the awaited call instead
  try {
    await client.connect();
  } catch (err) {
    throw new GmailError(explainGmailError(err));
  }
  try {
    return await fn(client);
  } finally {
    await client.logout().catch(() => client.close());
  }
}

/** All Mail (its name depends on Gmail's language), so archived replies are found too. */
export async function allMail(c: ImapFlow): Promise<string> {
  const boxes = await c.list();
  return boxes.find((b) => b.specialUse === "\\All")?.path ?? "[Gmail]/All Mail";
}

/**
 * How many emails your Gmail's Sent mail has to each address, at any time, so nobody gets a
 * second email from you (people you wrote to yourself included). One sign-in for the whole list,
 * read-only. Keys: the addresses in lower case. Throws when Gmail can't be asked, or when its
 * search answers for an address nobody has (then every answer would be wrong).
 */
export async function sentCounts(addresses: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const list = [...new Set(addresses.map((a) => a.trim().toLowerCase()))].filter((a) => /^[^\s@"()<>,;:\\]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(a));
  if (!list.length) return out;
  await withGmail(async (c) => {
    const lock = await c.getMailboxLock(await allMail(c), { readOnly: true });
    try {
      const probe = await c.search({ gmraw: `in:sent to:nobody-${Date.now()}@colddoor.invalid` }, { uid: true });
      if (probe && probe.length) throw new GmailError("Gmail's search found mail for an address nobody has, so its answers can't be trusted");
      for (const a of list) {
        const found = await c.search({ gmraw: `in:sent to:${a}` }, { uid: true });
        out.set(a, found ? found.length : 0);
      }
    } finally {
      lock.release();
    }
  });
  return out;
}
