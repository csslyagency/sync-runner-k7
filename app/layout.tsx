import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import "./theme-dark.css";
import { EarlyTaps } from "@/components/EarlyTaps";
import { EARLY_TAPS_SCRIPT } from "@/lib/early-taps";
import { THEME_SCRIPT } from "@/lib/theme";

const geist = Geist({ subsets: ["latin"], display: "swap", variable: "--font-geist" });
// used for keys and addresses only: fetched when a page shows one, not before every page
const geistMono = Geist_Mono({ subsets: ["latin"], display: "swap", variable: "--font-geist-mono", preload: false });

export const metadata: Metadata = {
  title: { default: "ColdDoor · startups hiring now, and the founder to write to", template: "%s · ColdDoor" },
  description: "Your profile, matched to startups that are hiring, with the founder's contact and a short email to send.",
  robots: { index: false, follow: false },
};

// No `viewport` export: Next already sends width=device-width, initial-scale=1, and an explicit
// export made the dev server reload the page in a loop on this Next version.

export const dynamic = "force-dynamic";
// Background jobs (drafting, scoring, scheduling) may use up to Vercel's 5-minute limit.
export const maxDuration = 300;

/** The page frame only; the signed-in app (sidebar, data) is app/(app)/layout.tsx. */
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // the theme script sets html's class before React hydrates, so React shouldn't warn about it
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: `${THEME_SCRIPT};${EARLY_TAPS_SCRIPT}` }} />
      </head>
      <body className={`${geist.variable} ${geistMono.variable} min-h-screen font-sans`}>
        {children}
        <EarlyTaps />
      </body>
    </html>
  );
}
