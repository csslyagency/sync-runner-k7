import { Meter } from "./ui";

/** Turso's free plan (turso.tech/pricing, checked 22 Dec 2026): past a limit every database stops until the month resets. */
const FREE = { rowsRead: 500_000_000, rowsWritten: 10_000_000, storageBytes: 5 * 1024 ** 3, databases: 100 };
const num = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n));
const bytes = (n: number) => (n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(2)} GB` : `${Math.round(n / 1024 ** 2)} MB`);

export function FreePlan({ usage }: { usage: { rowsRead: number; rowsWritten: number; storageBytes: number; databases: number } }) {
  return (
    <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
      <Meter label="Rows read" used={usage.rowsRead} limit={FREE.rowsRead} fmt={num} />
      <Meter label="Rows written" used={usage.rowsWritten} limit={FREE.rowsWritten} fmt={num} />
      <Meter label="Storage" used={usage.storageBytes} limit={FREE.storageBytes} fmt={bytes} />
      <Meter label="Databases" used={usage.databases} limit={FREE.databases} />
    </div>
  );
}
