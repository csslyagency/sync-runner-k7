import { usableResumes } from "./resumes-here";
import { gasReady } from "./gas";
import { gmailReady } from "./gmail-account";
import { getProfile } from "./profile";
import { secretSource } from "./secrets";
import { getSettings } from "./settings";

export interface SetupStep {
  key: string;
  done: boolean;
  title: string;
  body: string;
  href: string;
  guide: string;
}

/** What a new person sets up, in order, and whether each is done (from their own data). */
export function setupSteps(): SetupStep[] {
  const p = getProfile();
  const s = getSettings();
  const prefs = p.preferences as unknown as Record<string, unknown>;
  const hasPrefs = Boolean(prefs && Object.values(prefs).some((v) => (Array.isArray(v) ? v.length > 0 : Boolean(v))));
  return [
    {
      key: "profile",
      done: Boolean(p.name && (p.headline || p.raw_text || p.resume_text) && hasPrefs),
      title: "Your profile",
      body: "Your name, links, and the roles and places you want. Matching and every email start from it.",
      href: "/profile",
      guide: "/guides#start",
    },
    {
      key: "resume",
      done: usableResumes().length > 0 || Boolean(p.resume_text),
      title: "Upload your resume",
      body: "A PDF on Best fit. It's attached to first emails and used to tailor each one.",
      href: "/fit",
      guide: "/guides#resume",
    },
    {
      key: "gemini",
      done: secretSource("gemini_api_key") === "app",
      title: "Connect Gemini (free)",
      body: "Writes each email in your voice. A free key from Google AI Studio, 2 minutes.",
      href: "/settings#connections",
      guide: "/guides#gemini",
    },
    {
      key: "gmail",
      done: gmailReady(),
      title: "Connect your Gmail",
      body: "Sends from your own address and spots replies, with a Google app password.",
      href: "/settings#connections",
      guide: "/guides#gmail",
    },
    {
      key: "google-sender",
      done: gasReady(),
      title: "Send at the planned time",
      body: "A small Google script in your account sends each email at a good hour in the founder's time zone.",
      href: "/settings#connections",
      guide: "/guides#google-sender",
    },
    {
      key: "autopilot",
      done: s.send_mode === "auto" && !s.automation_paused,
      title: "Turn on the autopilot",
      body: "New matches are written, approved and planned after every refresh, without you. Or keep reviewing each email yourself.",
      href: "/settings#sending",
      guide: "/guides#autopilot",
    },
  ];
}
