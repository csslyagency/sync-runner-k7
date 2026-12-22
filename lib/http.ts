/** Polite HTTP helpers: ColdDoor's own name, timeouts, size caps. No personal data is ever sent. */

/** What ColdDoor calls itself to every site it reads (every hiring system answers it; checked 23 Dec 2026). */
export const UA = "ColdDoor/1.0 (job discovery; https://colddoor.vercel.app)";

export async function getText(
  url: string,
  { timeoutMs = 20_000, maxBytes = 3_000_000, accept = "text/html,application/xhtml+xml" } = {},
): Promise<{ ok: boolean; status: number; text: string; finalUrl: string }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": UA, Accept: accept, "Accept-Language": "en" },
      redirect: "follow",
      signal: ctrl.signal,
    });
    const reader = res.body?.getReader();
    if (!reader) return { ok: res.ok, status: res.status, text: "", finalUrl: res.url };
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      chunks.push(value);
      if (size > maxBytes) {
        await reader.cancel();
        break;
      }
    }
    const text = new TextDecoder("utf-8").decode(Buffer.concat(chunks.map((c) => Buffer.from(c))));
    return { ok: res.ok, status: res.status, text, finalUrl: res.url };
  } catch {
    return { ok: false, status: 0, text: "", finalUrl: url };
  } finally {
    clearTimeout(timer);
  }
}

export async function getJson<T>(url: string, opts: { timeoutMs?: number } = {}): Promise<T | null> {
  const r = await getText(url, { timeoutMs: opts.timeoutMs ?? 45_000, maxBytes: 40_000_000, accept: "application/json" });
  if (!r.ok) return null;
  try {
    return JSON.parse(r.text) as T;
  } catch {
    return null;
  }
}

/** YC pages are Inertia apps: the data sits in a data-page="{...}" attribute. */
export function inertiaProps<T = Record<string, unknown>>(html: string): T | null {
  const m = /data-page="([^"]+)"/.exec(html);
  if (!m) return null;
  const json = m[1]
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
  try {
    return (JSON.parse(json) as { props: T }).props;
  } catch {
    return null;
  }
}
