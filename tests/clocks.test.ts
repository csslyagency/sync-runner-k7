import assert from "node:assert/strict";
import fs from "node:fs";
import { mock, test } from "node:test";
import { madeUpPerson, throwawayAccounts } from "./helpers";

/** The nights the clocks change: where the people live who get emails, where you live, and where Google counts its free day. */

throwawayAccounts();

test("their working day starts at 8 by their own clock, the week before and after it changes", async () => {
  const { findSlot, slotsFrom } = await import("../lib/mailer");
  const s = { send_via: "gmail", daily_cap: 50, warmup: false, weekdays_only: true, send_window_start: 8, send_window_end: 18, send_timing: "smart" } as never;
  // [where, asked on Friday evening there, and Monday 8:00 there]
  const mondays: [zone: string, friday: string, monday: string][] = [
    ["America/New_York", "2026-03-06T18:30:00-05:00", "2026-03-09T08:00:00-04:00"],
    ["America/New_York", "2026-10-30T18:30:00-04:00", "2026-11-02T08:00:00-05:00"],
    ["America/Los_Angeles", "2027-03-12T18:30:00-08:00", "2027-03-15T08:00:00-07:00"],
    ["Europe/London", "2026-03-27T18:30:00Z", "2026-03-30T08:00:00+01:00"],
    ["Europe/Berlin", "2026-10-23T18:30:00+02:00", "2026-10-26T08:00:00+01:00"],
    ["Australia/Sydney", "2026-10-02T18:30:00+10:00", "2026-10-05T08:00:00+11:00"],
    ["Asia/Kolkata", "2026-10-23T18:30:00+05:30", "2026-10-26T08:00:00+05:30"],
  ];
  for (const [zone, friday, monday] of mondays) {
    const late = findSlot(slotsFrom([]), zone, s, Date.parse(friday))! - Date.parse(monday);
    assert.ok(late >= 0 && late < 5 * 60_000, `${zone} after ${friday}: ${new Date(Date.parse(monday) + late).toISOString()}, not ${monday}`);
  }
  // sending at weekends too: the very Sunday it changes
  for (const [zone, saturday, sunday] of [
    ["America/New_York", "2026-03-07T23:00:00-05:00", "2026-03-08T08:00:00-04:00"],
    ["America/New_York", "2026-10-31T23:00:00-04:00", "2026-11-01T08:00:00-05:00"],
  ]) {
    const late = findSlot(slotsFrom([]), zone, { ...(s as object), weekdays_only: false } as never, Date.parse(saturday))! - Date.parse(sunday);
    assert.ok(late >= 0 && late < 5 * 60_000, `${zone} after ${saturday}: ${late / 60_000} minutes off`);
  }
});

test("“applied today” is your own day, also when it has 23 or 25 hours", async (t) => {
  const { tenantOf } = await import("../lib/accounts");
  const { runAs } = await import("../lib/tenant");
  const { appliedCounts } = await import("../lib/apply-list");
  const { db } = await import("../lib/db");
  const { getProfile, saveProfile } = await import("../lib/profile");
  const u = await madeUpPerson("clock@example.test");
  t.after(() => mock.timers.reset());
  runAs(tenantOf(u), () => {
    saveProfile({ ...getProfile(), location: "New York, USA" });
    const c = db();
    const at = new Date().toISOString();
    c.prepare('INSERT INTO companies (id, "key", name, created_at, updated_at) VALUES (1, \'acme\', \'Acme\', ?, ?)').run(at, at);
    const days: [now: string, today: string[], not: string[]][] = [
      // the long day: ten past midnight was 24 hours and 45 minutes ago, and it's still the same day
      ["2026-11-01T23:55:00-05:00", ["2026-11-01T00:10:00-04:00", "2026-11-01T01:30:00-04:00", "2026-11-01T01:30:00-05:00"], ["2026-10-31T23:50:00-04:00"]],
      ["2026-03-08T23:55:00-04:00", ["2026-03-08T00:10:00-05:00", "2026-03-08T03:05:00-04:00"], ["2026-03-07T23:50:00-05:00"]],
    ];
    for (const [now, today, not] of days) {
      c.exec("DELETE FROM job_marks");
      [...today, ...not].forEach((when, i) => {
        c.prepare("INSERT OR IGNORE INTO jobs (id, company_id, source, source_id, title, created_at) VALUES (?, 1, 'hn', ?, 'Engineer', ?)").run(i + 1, `c${i}`, at);
        c.prepare("INSERT INTO job_marks (job_id, status, applied_at, updated_at) VALUES (?, 'applied', ?, ?)").run(i + 1, new Date(when).toISOString(), at);
      });
      mock.timers.enable({ apis: ["Date"], now: Date.parse(now) });
      assert.deepEqual(appliedCounts(), { today: today.length, total: today.length + not.length }, now);
      mock.timers.reset();
    }
  });
});

test("the free AI plan starts again at midnight in California, whatever its clock did that night", async () => {
  const { nextPacificMidnight } = await import("../lib/ai");
  for (const [now, midnight] of [
    ["2026-03-08T01:30:25-08:00", "2026-03-09T00:00:00-07:00"],
    ["2026-03-07T23:59:10-08:00", "2026-03-08T00:00:00-08:00"],
    ["2026-10-31T20:00:00-07:00", "2026-11-01T00:00:00-07:00"],
    ["2026-11-01T01:30:00-07:00", "2026-11-02T00:00:00-08:00"],
    ["2026-11-01T12:00:00-08:00", "2026-11-02T00:00:00-08:00"],
    ["2026-07-01T00:00:00-07:00", "2026-07-02T00:00:00-07:00"],
  ])
    assert.equal(new Date(Math.floor(nextPacificMidnight(Date.parse(now)) / 1000) * 1000).toISOString(), new Date(midnight).toISOString(), now);
});

test("no page writes a time in the server's own time zone", () => {
  // what the server writes is in ITS zone (UTC once deployed): a time is written in the browser (LocalWhen,
  // LocalTime), or says which zone it means
  const files = ["app", "components", "lib"].flatMap((dir) =>
    (fs.readdirSync(new URL(`../${dir}`, import.meta.url), { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f)).map((f) => `${dir}/${f}`),
  );
  const slips = files.flatMap((f) => {
    const text = fs.readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
    if (/^\s*["']use client["']/.test(text)) return [];
    return text.split("\n").flatMap((line, i) => (/new Date\(.*\.toLocale(Date|Time)?String\(/.test(line) && !line.includes("timeZone:") ? [`${f}:${i + 1}`] : []));
  });
  assert.ok(files.length > 200, "it looked at the app");
  assert.deepEqual(slips, []);
});
