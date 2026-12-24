/** A careers board's own page, for people: "greenhouse", "acme" → its address; null for one ColdDoor only knows as a feed. */
export function boardPage(provider: string, slug: string): string | null {
  const s = encodeURIComponent(slug);
  switch (provider) {
    case "greenhouse":
      return `https://job-boards.greenhouse.io/${s}`;
    case "lever":
      return `https://jobs.lever.co/${s}`;
    case "ashby":
      return `https://jobs.ashbyhq.com/${s}`;
    case "workable":
      return `https://apply.workable.com/${s}`;
    case "recruitee":
      return `https://${s}.recruitee.com`;
    case "workday": {
      const [tenant, shard, site] = slug.split("|");
      return tenant && shard && site ? `https://${encodeURIComponent(tenant)}.${encodeURIComponent(shard)}.myworkdayjobs.com/${encodeURIComponent(site)}` : null;
    }
    default:
      return null;
  }
}
