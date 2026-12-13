/** Client-safe helpers for sending by hand from your own mail app. */

export function gmailComposeUrl(to: string, subject: string, body: string, account?: string): string {
  const params = new URLSearchParams({ view: "cm", fs: "1", to, su: subject, body });
  if (account) params.set("authuser", account);
  return `https://mail.google.com/mail/?${params.toString()}`;
}

export function mailtoUrl(to: string, subject: string, body: string): string {
  return `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
