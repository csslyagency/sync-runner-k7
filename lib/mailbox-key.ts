/** The mailbox an address delivers to: case, spaces and "+tags" don't matter, and Gmail ignores dots. */
export function mailboxKey(address: string | null | undefined): string {
  const a = String(address ?? "")
    .trim()
    .toLowerCase()
    .replace(/^mailto:/, "")
    .replace(/^<+|>+$/g, "");
  const at = a.lastIndexOf("@");
  if (at < 1) return a;
  const local = a.slice(0, at).replace(/\+.*$/, "");
  let domain = a.slice(at + 1).replace(/\.+$/, "");
  if (domain === "googlemail.com") domain = "gmail.com";
  return `${domain === "gmail.com" ? local.replace(/\./g, "") : local}@${domain}`;
}
