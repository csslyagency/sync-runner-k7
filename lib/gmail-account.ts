import { getSecret } from "./secrets";
import { setting } from "./settings";

/**
 * Your connected Gmail account (Settings → Gmail): the address and the Google app password.
 * Kept apart from lib/gmail.ts so the mailer can use it without importing the reply reader.
 */
export function gmailAddress(): string {
  return (setting("gmail_address") ?? "").trim().toLowerCase();
}

export function gmailPassword(): string | null {
  const p = getSecret("gmail_app_password");
  return p ? p.replace(/\s+/g, "") : null;
}

export function gmailReady(): boolean {
  return Boolean(gmailAddress() && gmailPassword());
}
