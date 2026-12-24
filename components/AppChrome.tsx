"use client";

import { useLinkStatus } from "next/link";
import { AutopilotSwitch, type AutopilotState } from "./AutopilotSwitch";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { areaOf, areaOfPath, baseOf, homeOf, MODES, WORKSPACE_ICON, type WorkspaceMode } from "@/lib/workspace-types";
import Link, { NAV_EVENT, spare } from "./Link";
import { LocalWhen } from "./LocalWhen";
import { Logo } from "./Logo";
import { PageLoading } from "./PageLoading";
import { PendingButton } from "./PendingButton";
import { Problem } from "./Problem";
import { Shortcuts, ShortcutsButton } from "./Shortcuts";
import { Avatar, Icon, Spinner, type IconName } from "./ui";
import { WorkspaceList, WorkspaceMenu, type MenuWorkspace } from "./WorkspaceMenu";
import { MenuContext, WhoContext } from "./workspace-here";

/** letter: after "g" on the keyboard (components/Shortcuts.tsx), different for each page of a menu. */
const NAV: { href: string; label: string; short: string; icon: IconName; letter: string }[] = [
  { href: "/dashboard", label: "Dashboard", short: "Home", icon: "chart" as const, letter: "d" },
  { href: "/high-fit", label: "High-fit jobs", short: "High fit", icon: "check" as const, letter: "i" },
  { href: "/", label: "Matches", short: "Matches", icon: "target" as const, letter: "m" },
  { href: "/jobs", label: "Jobs", short: "Jobs", icon: "file" as const, letter: "j" },
  { href: "/startups", label: "All startups", short: "Startups", icon: "list" as const, letter: "t" },
  { href: "/companies", label: "Companies abroad", short: "Companies", icon: "globe" as const, letter: "c" },
  { href: "/outbox", label: "Outbox", short: "Outbox", icon: "send" as const, letter: "o" },
  { href: "/replies", label: "Replies", short: "Replies", icon: "mail" as const, letter: "r" },
  { href: "/alerts", label: "Job alerts", short: "Alerts", icon: "bell" as const, letter: "a" },
  { href: "/numbers", label: "Numbers", short: "Numbers", icon: "trend" as const, letter: "n" },
  { href: "/fit", label: "Best fit", short: "Best fit", icon: "sparkles" as const, letter: "b" },
  { href: "/daily", label: "Daily searches", short: "Daily", icon: "search" as const, letter: "y" },
  { href: "/preferences", label: "Preferences", short: "Preferences", icon: "sliders" as const, letter: "p" },
  { href: "/profile", label: "Profile", short: "Profile", icon: "user" as const, letter: "f" },
  { href: "/guides", label: "Guides", short: "Guides", icon: "book" as const, letter: "g" },
  { href: "/settings", label: "Settings", short: "Settings", icon: "settings" as const, letter: "s" },
  { href: "/health", label: "Health", short: "Health", icon: "pulse" as const, letter: "h" },
];
// sidebar section labels, shown above the first item of each group
const SECTION_START: Record<string, string> = { "/dashboard": "Workspace", "/fit": "You", "/guides": "Help" };
// the phone tab bar has room for five; the rest are under the top bar's menu
const TABS = ["/dashboard", "/", "/jobs", "/outbox", "/settings"];

// the pages people move between: ready before you tap them
const MAIN = ["/dashboard", "/", "/jobs", "/outbox", "/replies", "/settings"];

interface Menu {
  nav: typeof NAV;
  sections: Record<string, string>;
  tabs: string[];
  main: string[];
}
const JOBS_MENU: Menu = { nav: NAV, sections: SECTION_START, tabs: TABS, main: MAIN };

/** A workspace of client work (lib/workspaces.ts) has its own pages, under /c or /f, and its own words for them. */
function workMenu(mode: WorkspaceMode): Menu {
  const at = baseOf(mode);
  const w = MODES[mode];
  return {
    nav: [
      { href: at, label: "Overview", short: "Overview", icon: "chart", letter: "v" },
      { href: `${at}/high-fit`, label: "High-fit work", short: "High fit", icon: "check", letter: "i" },
      { href: `${at}/opportunities`, label: "Opportunities", short: "Work", icon: "briefcase", letter: "w" },
      { href: `${at}/companies`, label: "Companies abroad", short: "Companies", icon: "globe", letter: "b" },
      { href: `${at}/proposals`, label: w.Pieces, short: w.Pieces, icon: "file", letter: mode === "contractor" ? "a" : "p" },
      { href: `${at}/outbox`, label: "Outbox", short: "Outbox", icon: "send", letter: "o" },
      { href: `${at}/replies`, label: "Replies", short: "Replies", icon: "mail", letter: "r" },
      { href: `${at}/clients`, label: "Clients", short: "Clients", icon: "list", letter: "c" },
      { href: `${at}/numbers`, label: "Numbers", short: "Numbers", icon: "trend", letter: "n" },
      { href: `${at}/automation`, label: "Automation", short: "Automation", icon: "bolt", letter: "m" },
      { href: `${at}/searches`, label: "Preferences", short: "Preferences", icon: "sliders", letter: "l" },
      { href: `${at}/sources`, label: "Job sources", short: "Sources", icon: "book", letter: "j" },
      { href: `${at}/profile`, label: w.profile, short: "Profile", icon: "user", letter: "f" },
      { href: `${at}/settings`, label: "Settings", short: "Settings", icon: "settings", letter: "s" },
      { href: `${at}/health`, label: "Health", short: "Health", icon: "pulse", letter: "h" },
    ],
    sections: { [at]: w.title, [`${at}/profile`]: "You" },
    tabs: [at, `${at}/opportunities`, `${at}/proposals`, `${at}/clients`, `${at}/settings`],
    main: [at, `${at}/opportunities`, `${at}/proposals`, `${at}/clients`],
  };
}
const WORK_MENU: Record<WorkspaceMode, Menu> = { contractor: workMenu("contractor"), freelance: workMenu("freelance"), combined: workMenu("combined") };

/**
 * Fetches the main pages in the background, one at a time, once you've been quiet for a moment. Any
 * tap or key stops it, so it's never in the way of what you're doing. They stay ready for 3 minutes
 * (next.config.ts, staleTimes), and one that's still ready isn't fetched again.
 */
function useWarmPages(path: string, main: string[] = MAIN): Set<string> {
  const [warm, setWarm] = useState<Set<string>>(new Set());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const todo = main.filter((h) => h !== path);
    let stopWatching = () => {};
    const next = (i: number) => {
      if (i >= todo.length || document.hidden || !spare()) return;
      // one at a time: the next starts when this one has arrived, so a tap never waits behind several
      const seen = new PerformanceObserver((list) => {
        const here = list.getEntriesByType("resource") as PerformanceResourceTiming[];
        if (here.some((e) => e.name.includes("_rsc") && new URL(e.name).pathname === todo[i] && e.encodedBodySize > 1500)) go();
      });
      const go = () => {
        stopWatching();
        clearTimeout(timer);
        timer = setTimeout(() => next(i + 1), 100);
      };
      stopWatching = () => seen.disconnect();
      seen.observe({ type: "resource" });
      setWarm((w) => new Set(w).add(todo[i]));
      timer = setTimeout(go, 4000); // still ready from before (nothing to fetch), or lost
    };
    const wait = (ms: number) => {
      stopWatching();
      clearTimeout(timer);
      setWarm((w) => (w.size ? new Set() : w));
      timer = setTimeout(() => next(0), ms);
    };
    const quiet = () => wait(2500); // busy on this page (approving one after another, typing): not after every tap
    wait(700); // just opened
    const events = ["pointerdown", "keydown", "visibilitychange", NAV_EVENT];
    for (const e of events) window.addEventListener(e, quiet, true);
    return () => {
      stopWatching();
      clearTimeout(timer);
      for (const e of events) window.removeEventListener(e, quiet, true);
    };
  }, [path, main]);
  return warm;
}

function active(path: string, href: string) {
  // a workspace's start page is active only on itself, not on every page below it
  return href === "/" || href === "/f" || href === "/c" ? path === href : path === href || path.startsWith(`${href}/`);
}

/**
 * Instant feedback on a nav click: a small wheel appears beside the item while its page is on the
 * way (the page's skeleton shows as soon as it arrives). A fixed-size slot, so nothing shifts.
 */
function NavPending({ className = "" }: { className?: string }) {
  const { pending } = useLinkStatus();
  return <span className={`grid h-3.5 w-3.5 shrink-0 place-items-center ${className}`}>{pending && <Spinner className="h-3.5 w-3.5" />}</span>;
}

/**
 * What was just tapped, until its page is here. The menu moves to it at once; if the page takes more
 * than a blink, its placeholder shows (already in the browser, so it doesn't wait for the internet).
 */
function useGoing(here: string) {
  const [going, setGoing] = useState<string | null>(null);
  const [slow, setSlow] = useState(false);
  const [was, setWas] = useState(here);
  if (was !== here) {
    setWas(here);
    setGoing(null);
    setSlow(false);
  }
  useEffect(() => {
    const start = (e: Event) => {
      const to = new URL(String((e as CustomEvent<string>).detail || "/"), location.href);
      if (to.pathname === location.pathname && to.search === location.search) return;
      setSlow(false);
      setGoing(`${to.pathname}${to.search}`);
    };
    // back and forward: the address has already changed when this fires
    const back = () => {
      setSlow(false);
      setGoing(`${location.pathname}${location.search}`);
    };
    window.addEventListener(NAV_EVENT, start);
    window.addEventListener("popstate", back);
    return () => {
      window.removeEventListener(NAV_EVENT, start);
      window.removeEventListener("popstate", back);
    };
  }, []);
  useEffect(() => {
    if (!going) return;
    const show = setTimeout(() => setSlow(true), 150); // on a good connection the page is here before this: no flicker
    const giveUp = setTimeout(() => setGoing(null), 25_000); // offline, or the browser went elsewhere
    return () => {
      clearTimeout(show);
      clearTimeout(giveUp);
    };
  }, [going]);
  return { going: going === here ? null : going, slow };
}

/**
 * The menu stays on screen from page to page, so going back to a page of another product (Back, or
 * an old link) would leave the wrong menu around it: everything is drawn again, once.
 */
function useRightMenu(path: string, workspace: MenuWorkspace | undefined) {
  const router = useRouter();
  const asked = useRef("");
  const area = areaOfPath(path);
  const wrong = workspace && area !== "account" && area !== areaOf(workspace) ? `${workspace.id}@${path}` : "";
  useEffect(() => {
    if (wrong && asked.current !== wrong) router.refresh();
    asked.current = wrong;
  }, [wrong, router]);
}

export function AppChrome({
  children,
  ai,
  mail,
  mailLabel = "Brevo",
  toReview,
  signOut,
  autopilot,
  account,
  aiProblem = null,
  stale = null,
  unreadReplies = 0,
  who = null,
  workspace,
  workspaces = [],
}: {
  children: ReactNode;
  ai: boolean;
  mail: boolean;
  mailLabel?: string;
  toReview: number;
  signOut: boolean;
  /** accounts mode: who is signed in (owners also get the Admin page) */
  account?: { name: string; email: string; admin: boolean };
  autopilot: AutopilotState;
  /** Gemini keeps failing and nothing covers for it: why */
  aiProblem?: string | null;
  /** nothing new has been looked for since then (lib/scheduler.ts, discoveryStale) */
  stale?: string | null;
  /** replies you haven't read yet (Replies page) */
  unreadReplies?: number;
  /** whose pages these are, as a code for the browser extension */
  who?: string | null;
  /** accounts mode: the workspace this is (lib/workspaces.ts), and every one you may switch to */
  workspace?: MenuWorkspace;
  workspaces?: MenuWorkspace[];
}) {
  const free = workspace?.kind === "freelance";
  const menuOf = free ? WORK_MENU[workspace.mode ?? "combined"] : JOBS_MENU;
  const { tabs, sections } = menuOf;
  // Health follows the scheduled work of a ColdDoor with accounts
  const nav = workspace ? menuOf.nav : menuOf.nav.filter((n) => n.href !== "/health");
  const home = workspace ? homeOf(workspace) : "/dashboard";
  const settingsHref = free ? `${home}/settings` : "/settings";
  const healthHref = free ? `${home}/health` : "/health";
  const current = usePathname() ?? "/";
  useRightMenu(current, workspace);
  const query = useSearchParams()?.toString() ?? "";
  const { going, slow } = useGoing(`${current}${query ? `?${query}` : ""}`);
  const path = going?.split("?")[0] ?? current; // the menu follows your tap, not the page's arrival
  const elsewhere = going !== null && path !== current;
  const warm = useWarmPages(current, menuOf.main);
  const [menu, setMenu] = useState(false);
  useEffect(() => setMenu(false), [path]);
  useEffect(() => {
    if (!menu) return;
    const close = (e: KeyboardEvent) => e.key === "Escape" && setMenu(false);
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [menu]);
  if (path === "/login") return <main className="min-h-screen">{children}</main>;
  const more = [
    ...nav.filter((n) => !tabs.includes(n.href)),
    ...(account ? [{ href: "/account", label: "Account", short: "Account", icon: "user" as const }] : []),
    ...(account?.admin ? [{ href: "/admin", label: "Admin", short: "Admin", icon: "shield" as const }] : []),
  ];

  return (
    <WhoContext.Provider value={who}>
    <MenuContext.Provider value={workspace?.id ?? null}>
    <Shortcuts jumps={nav} />
    <div className="lg:flex">
      {going && <div className="nav-progress" role="status" aria-label="Loading the page" />}
      {/* desktop sidebar */}
      <aside className="aurora-night sticky top-0 hidden h-screen w-[280px] shrink-0 flex-col overflow-hidden px-4 py-6 text-white lg:flex">
        <Link href={home} className="relative flex items-center gap-3 px-2">
          <Logo dark size={36} />
        </Link>
        {workspace && <WorkspaceMenu key={workspace.id} here={workspace} all={workspaces} />}
        <nav className="scroll-thin relative mt-7 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto pb-4 pr-1" aria-label="Main">
          {[...nav, ...(account?.admin ? [{ href: "/admin", label: "Admin", short: "Admin", icon: "shield" as const }] : [])].map((n) => {
            const on = active(path, n.href);
            const section = sections[n.href];
            return (
              <div key={n.href} className="contents">
                {section && <p className={`mb-1.5 px-3 text-[11.5px] font-semibold uppercase tracking-[0.14em] text-white/65 ${n.href === home ? "" : "mt-5"}`}>{section}</p>}
              <Link
                warm={warm.has(n.href)}
                href={n.href}
                className={`group relative flex h-10 items-center gap-3 rounded-xl px-3 text-[15.5px] font-medium transition-all duration-200 ${
                  on
                    ? "bg-gradient-to-r from-white/[0.14] to-white/[0.03] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
                    : "text-white/75 hover:translate-x-[3px] hover:bg-gradient-to-r hover:from-white/[0.09] hover:to-white/[0.02] hover:text-white"
                }`}
              >
                {on && <span className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-gradient-to-b from-[#a594ff] to-[#22d3ee]" />}
                <Icon
                  name={n.icon}
                  className={`h-[19px] w-[19px] transition duration-200 ${on ? "text-[#a5f3fc]" : "group-hover:scale-110 group-hover:text-[#a5f3fc]"}`}
                />
                <span className="flex-1">{n.label}</span>
                <NavPending className="text-[#a5f3fc]" />
                {n.href === "/outbox" && toReview > 0 && (
                  <span className="rounded-full bg-gradient-to-r from-brand-500 to-[#4f46e5] px-2 py-0.5 text-[12px] font-semibold leading-4 text-white shadow-[0_0_14px_rgba(114,89,255,0.6)]">
                    {toReview}
                  </span>
                )}
                {n.href.endsWith("/replies") && unreadReplies > 0 && (
                  <span className="rounded-full bg-gradient-to-r from-emerald-700 to-teal-700 px-2 py-0.5 text-[12px] font-semibold leading-4 text-white shadow-[0_0_14px_rgba(16,185,129,0.5)]">
                    {unreadReplies}
                  </span>
                )}
              </Link>
              </div>
            );
          })}
        </nav>
        <div className="relative shrink-0 rounded-2xl border border-white/10 bg-white/[0.05] p-3 backdrop-blur-sm">
          {!free && <AutopilotSwitch state={autopilot} dark compact />}
          <Link
            href={`${settingsHref}#connections`}
            title="Connections in Settings"
            className="group/conn mt-2 flex items-center gap-3 rounded-lg px-1.5 py-1 text-[12.5px] text-white/65 transition hover:bg-white/[0.07] hover:text-white/85"
          >
            {[
              [ai, free ? "AI" : "Gemini"],
              [mail, free ? "Email" : mailLabel],
            ].map(([ok, name]) => (
              <span key={String(name)} className="inline-flex items-center gap-1.5">
                <span className={`h-1.5 w-1.5 rounded-full ${ok ? "bg-emerald-400 shadow-[0_0_0_3px_rgba(52,211,153,0.18)]" : "bg-white/25"}`} />
                {name}
              </span>
            ))}
            <Icon name="chevron" className="ml-auto h-3 w-3 opacity-0 transition group-hover/conn:translate-x-0.5 group-hover/conn:opacity-60" />
          </Link>
          {signOut && (
            <form action="/api/logout" method="post" className="mt-2 flex items-center gap-1.5 border-t border-white/10 pt-2">
              {account ? (
                <Link href="/account" title={account.email} className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg p-1 transition hover:bg-white/[0.07]">
                  <Avatar name={account.name} size={30} />
                  <span className="min-w-0">
                    <span className="block truncate text-[13.5px] font-semibold text-white/90">{account.name}</span>
                    <span className="block truncate text-[11.5px] text-white/65">{account.email}</span>
                  </span>
                </Link>
              ) : (
                <span className="flex-1" />
              )}
              <ShortcutsButton />
              <PendingButton
                title="Sign out"
                aria-label="Sign out"
                className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-white/65 transition hover:bg-white/10 hover:text-white"
                pendingText={<span className="sr-only">Signing out</span>}
              >
                <Icon name="logout" className="h-4 w-4" />
              </PendingButton>
            </form>
          )}
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        {/* phone top bar */}
        <header className="glass sticky top-0 z-30 flex h-14 items-center justify-between border-b border-line/80 px-4 lg:hidden">
          <Link href={free ? home : "/"} className="flex items-center gap-2.5">
            <Logo size={32} />
          </Link>
          <div className="-mr-1.5 flex items-center">
            {(free
              ? [{ href: "/start?choose=1", icon: WORKSPACE_ICON[areaOf(workspace)], label: `Switch workspace (this is ${workspace.name})` }]
              : [
                  ...(workspace ? [{ href: "/start?choose=1", icon: WORKSPACE_ICON.jobs, label: "Switch workspace (this is Regular Jobs)" }] : []),
                  { href: "/fit", icon: "sparkles" as const, label: "Best fit" },
                  { href: "/profile", icon: "user" as const, label: "Profile" },
                ]
            ).map((l) => (
              <Link
                key={l.href}
                href={l.href}
                aria-label={l.label}
                className={`grid h-10 w-10 place-items-center rounded-xl transition ${active(path, l.href) ? "bg-brand-50 text-brand-600" : "text-muted hover:bg-black/[0.04]"}`}
              >
                <Icon name={l.icon} className="h-5 w-5" />
              </Link>
            ))}
            <button
              type="button"
              aria-label="More"
              aria-expanded={menu}
              onClick={() => setMenu((m) => !m)}
              className={`grid h-10 w-10 place-items-center rounded-xl transition ${menu ? "bg-brand-50 text-brand-600" : "text-muted hover:bg-black/[0.04]"}`}
            >
              <Icon name={menu ? "x" : "menu"} className="h-5 w-5" />
            </button>
          </div>
        </header>
        {menu && (
          <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-label="More">
            <button type="button" aria-label="Close" className="absolute inset-0 bg-black/20" onClick={() => setMenu(false)} />
            <div className="absolute inset-x-3 top-16 rounded-2xl border border-line bg-white p-2 shadow-[0_24px_60px_-20px_rgba(18,17,26,0.45)]">
              {account && (
                <div className="border-b border-line px-3 pb-2.5 pt-1.5">
                  <p className="truncate text-sm font-semibold">{account.name}</p>
                  <p className="truncate text-xs text-muted">{account.email}</p>
                </div>
              )}
              {workspace && (
                <div className="border-b border-line p-1 pb-2">
                  <WorkspaceList here={workspace.id} all={workspaces} light />
                </div>
              )}
              <div className="grid grid-cols-2 gap-1 p-1">
                {more.map((n) => (
                  <Link
                    key={n.href}
                    href={n.href}
                    className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium transition ${active(path, n.href) ? "bg-brand-50 text-brand-700" : "text-ink hover:bg-canvas"}`}
                  >
                    <Icon name={n.icon} className="h-[18px] w-[18px] text-muted" />
                    <span className="flex-1">{n.label}</span>
                    <NavPending className="text-brand-600" />
                  </Link>
                ))}
              </div>
              {signOut && (
                <form action="/api/logout" method="post" className="border-t border-line p-1 pt-2">
                  <PendingButton className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium text-muted transition hover:bg-canvas hover:text-ink" pendingText="Signing out…">
                    <Icon name="logout" className="h-[18px] w-[18px]" /> Sign out
                  </PendingButton>
                </form>
              )}
            </div>
          </div>
        )}
        <main className="safe-bottom mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-8 lg:px-10 lg:py-10">
          {aiProblem && path !== settingsHref && (
            <Link href={`${settingsHref}#connections`} className="mb-5 block rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900 transition hover:border-red-300" role="alert">
              <span className="font-semibold">Gemini isn&apos;t writing:</span> {aiProblem.slice(0, 220)}{" "}
              <span className="whitespace-nowrap font-medium underline">Fix it in Settings, or add Claude as backup →</span>
            </Link>
          )}
          {stale && path !== healthHref && (
            <Link href={healthHref} className="mb-5 block rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 transition hover:border-amber-300" role="status">
              <span className="font-semibold">No new {free ? "opportunities" : "jobs"} looked for</span> since <LocalWhen iso={stale} />.{" "}
              <span className="whitespace-nowrap font-medium underline">See Health →</span>
            </Link>
          )}
          {elsewhere && slow && <PageLoading path={path} />}
          {/* kept in place (what you typed too) until the next page is here */}
          <div className={elsewhere && slow ? "hidden" : going && slow ? "opacity-60 transition-opacity" : "contents"}>
            {/* one boundary for all pages, not one each: on a full load the outline goes first; after a tap React swaps in the finished page at once */}
            <Suspense fallback={<PageLoading path={current} />}>{children}</Suspense>
          </div>
        </main>
      </div>

      <Problem />

      {/* phone tab bar: floating */}
      <nav className="fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+0.75rem)] z-40 lg:hidden" aria-label="Main">
        <div
          className="mx-auto grid max-w-md rounded-2xl border border-line/80 bg-white/[0.97] p-1.5 shadow-[0_16px_40px_-12px_rgba(18,17,26,0.3)] backdrop-blur-xl"
          style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
        >
          {nav.filter((n) => tabs.includes(n.href)).map((n) => {
            const on = active(path, n.href);
            return (
              <Link
                warm={warm.has(n.href)}
                key={n.href}
                href={n.href}
                className={`relative flex flex-col items-center gap-1 rounded-xl py-2 text-[11.5px] font-semibold transition ${on ? "bg-brand-50 text-brand-700" : "text-faint"}`}
              >
                <Icon name={n.icon} className="h-[21px] w-[21px]" />
                {n.short.length > 10 ? <span className="text-[11px] tracking-tight">{n.short}</span> : n.short}
                <NavPending className="absolute left-1.5 top-1.5 text-brand-600" />
                {n.href === "/outbox" && toReview > 0 && (
                  <span className="absolute right-[18%] top-1 rounded-full bg-brand-600 px-1.5 text-[11px] font-semibold leading-4 text-white">{toReview}</span>
                )}
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
    </MenuContext.Provider>
    </WhoContext.Provider>
  );
}
