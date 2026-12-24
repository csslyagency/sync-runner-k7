import type { ComponentType } from "react";
import Matches from "@/app/(app)/(home)/outline";
import Account from "@/app/(app)/account/outline";
import Admin from "@/app/(app)/admin/outline";
import Alerts from "@/app/(app)/alerts/outline";
import Companies from "@/app/(app)/companies/outline";
import Daily from "@/app/(app)/daily/outline";
import Dashboard from "@/app/(app)/dashboard/outline";
import Fit from "@/app/(app)/fit/outline";
import Guides from "@/app/(app)/guides/outline";
import Health from "@/app/(app)/health/outline";
import HighFit from "@/app/(app)/high-fit/outline";
import Job from "@/app/(app)/jobs/[id]/outline";
import Jobs from "@/app/(app)/jobs/outline";
import Outbox from "@/app/(app)/outbox/outline";
import Preferences from "@/app/(app)/preferences/outline";
import Profile from "@/app/(app)/profile/outline";
import Replies from "@/app/(app)/replies/outline";
import Settings from "@/app/(app)/settings/outline";
import Sources from "@/app/(app)/sources/outline";
import Startup from "@/app/(app)/startups/[id]/outline";
import Startups from "@/app/(app)/startups/outline";
import Welcome from "@/app/(app)/welcome/outline";
import WorkAutomation from "@/app/(app)/f/automation/outline";
import WorkClient from "@/app/(app)/f/clients/[id]/outline";
import WorkClients from "@/app/(app)/f/clients/outline";
import WorkNumbers from "@/app/(app)/f/numbers/outline";
import WorkOpportunities from "@/app/(app)/f/opportunities/outline";
import WorkOutbox from "@/app/(app)/f/outbox/outline";
import WorkOverview from "@/app/(app)/f/outline";
import WorkProfile from "@/app/(app)/f/profile/outline";
import WorkProposal from "@/app/(app)/f/proposals/[id]/outline";
import WorkProposals from "@/app/(app)/f/proposals/outline";
import WorkReplies from "@/app/(app)/f/replies/outline";
import WorkReview from "@/app/(app)/f/review/outline";
import WorkSearches from "@/app/(app)/f/searches/outline";
import WorkSettings from "@/app/(app)/f/settings/outline";
import WorkSources from "@/app/(app)/f/sources/outline";

const PAGES: Record<string, ComponentType> = {
  "/": Matches, "/account": Account, "/admin": Admin, "/alerts": Alerts, "/companies": Companies, "/daily": Daily, "/dashboard": Dashboard, "/fit": Fit, "/guides": Guides, "/health": Health, "/high-fit": HighFit,
  "/jobs": Jobs, "/numbers": WorkNumbers, "/outbox": Outbox, "/preferences": Preferences, "/profile": Profile, "/replies": Replies, "/settings": Settings, "/sources": Sources, "/startups": Startups, "/welcome": Welcome,
};

/** Contractor and Freelance (/c and /f): the same pages, so the same outlines. */
const WORK_PAGES: Record<string, ComponentType> = {
  "": WorkOverview, "/automation": WorkAutomation, "/clients": WorkClients, "/companies": Companies, "/health": Health, "/high-fit": HighFit, "/numbers": WorkNumbers, "/opportunities": WorkOpportunities, "/outbox": WorkOutbox, "/profile": WorkProfile, "/proposals": WorkProposals,
  "/replies": WorkReplies, "/review": WorkReview, "/searches": WorkSearches, "/settings": WorkSettings, "/sources": WorkSources,
};

function outlineOf(path: string): ComponentType {
  const work = /^\/[cf](\/.*)?$/.exec(path);
  if (work) {
    const page = work[1] ?? "";
    return WORK_PAGES[page] ?? (page.startsWith("/proposals/") ? WorkProposal : page.startsWith("/clients/") ? WorkClient : WorkOverview);
  }
  return PAGES[path] ?? (path.startsWith("/jobs/") ? Job : path.startsWith("/startups/") ? Startup : Matches);
}

/**
 * The outline of a page (each page's outline.tsx), shown until the page is here: sent first on a full
 * load, and already in the browser when you tap. They're deliberately not Next's loading.tsx: with
 * those, React shows the outline a second time when the answer starts and then keeps the finished
 * page back for 0.3 s so it doesn't flicker (see the Suspense in AppChrome).
 */
export function PageLoading({ path }: { path: string }) {
  const Page = outlineOf(path);
  return <Page />;
}
