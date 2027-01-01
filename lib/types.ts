export type EmailStatus = "public" | "site" | "verified" | "guess" | "none";

export type DraftStatus =
  | "draft"
  | "approved"
  | "sending"
  | "scheduled" // accepted by Brevo, goes out at sent_at
  | "sent"
  | "failed"
  | "skipped"
  | "replied"
  | "interview"
  | "closed";

export interface ProfileAnalysis {
  strengths: string[]; // "What you do well"
  found_online: string[]; // "Your work we found online"
  summary: string; // "In short"
  skills: string[];
  target_roles: string[];
  years_experience: number | null;
  seniority: string;
  sources: string[];
}

export interface Preferences {
  roles: string[]; // role words to look for
  skills: string[]; // stack words that should raise a match
  locations: string[]; // places you would live and work in
  remote_ok: boolean;
  relocate_ok: boolean; // open to moving country if the company sponsors a visa
  avoid: string[]; // words that should sink a match (e.g. "clearance")
  max_years_required: number; // drop roles asking for more years than this
  wishes?: JobWishes; // what you said you look for (lib/wishes.ts); missing: matching as it always was
}

export interface JobWishes {
  presets: string[]; // ready-made roles (lib/roles.ts)
  titles: string[]; // job titles of your own, for any profession
  exclude: string[]; // a role with one of these in its title or employer is left out
  types: ("full_time" | "part_time" | "contract" | "internship")[]; // empty: any
  modes: ("remote" | "hybrid" | "onsite")[]; // empty: any
  places: string[]; // countries where you can take a job without a new visa, as typed; empty: the usual rule (India, remote, visa help)
  least: number | null; // the least you'd take
  leastPer: "year" | "month";
  currency: string;
}

export interface Profile {
  name: string;
  email: string;
  location: string;
  linkedin_url: string;
  github: string;
  website: string;
  headline: string;
  raw_text: string;
  linkedin_text: string; // text of your LinkedIn "Save to PDF" export
  resume_text: string; // text of your uploaded resume PDF
  analysis: ProfileAnalysis | null;
  proof_points: string;
  preferences: Preferences;
  updated_at: string | null;
}

export interface CompanyRow {
  id: number;
  key: string;
  name: string;
  website: string | null;
  domain: string | null;
  one_liner: string | null;
  description: string | null;
  location: string | null;
  country: string | null;
  team_size: number | null;
  batch: string | null;
  tags: string | null;
  yc_slug: string | null;
  regions: string | null;
  status: "new" | "shortlisted" | "skipped";
  best_score: number | null;
  ai_score: number | null;
  ai_reason: string | null;
  ai_angle: string | null;
  funded_at: string | null; // when news reported its latest round
  funding: string | null; // e.g. "$5M Seed"
  funding_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface PersonRow {
  id: number;
  company_id: number;
  full_name: string;
  title: string | null;
  bio: string | null;
  linkedin_url: string | null;
  twitter_url: string | null;
  hn_user: string | null;
  email: string | null;
  email_status: EmailStatus;
  email_source: string | null;
  is_founder: number;
}

export type JobSource =
  | "hn"
  | "yc"
  | "himalayas"
  | "remoteok"
  | "remotive"
  | "wwr"
  | "jobicy"
  | "workingnomads"
  | "workablejobs" // jobs.workable.com search (kept apart from Workable boards read directly)
  | "arbeitnow"
  | "fourdayweek"
  | "greenhouse"
  | "lever"
  | "ashby"
  | "workable"
  | "recruitee"
  | "smartrecruiters"
  | "breezy"
  | "keka"
  | "zohorecruit"
  | "personio"
  | "workday"
  | "teamtailor"
  | "bamboohr"
  | "rippling"
  | "gem"
  | "jobvite"
  | "pinpoint"
  | "comeet"
  | "join"
  | "manatal"
  | "jazzhr"
  | "phenom" // this one to "avature": from Stapply's open list (lib/ingest/open-list.ts)
  | "oracle"
  | "eightfold"
  | "darwinbox"
  | "talentbrew"
  | "avature"
  | "jsearch" // Google for Jobs
  | "vcboard" // a VC firm's portfolio job board (Getro), for roles on the company's own page
  | "adzuna"
  | "jooble"
  | "careers"; // schema.org JobPosting on the company's own careers page

export interface JobRow {
  id: number;
  source: JobSource;
  source_id: string;
  company_id: number;
  title: string | null;
  location: string | null;
  remote: string | null;
  visa: string | null;
  salary: string | null;
  experience: string | null;
  url: string | null;
  apply_url: string | null;
  text: string | null;
  posted_at: string | null;
  contact_emails: string | null;
  poster: string | null;
  rule_score: number | null;
  rule_reasons: string | null;
  reading?: string | null; // what it says of itself (lib/relevance/read.ts)
  ai_reading?: string | null; // what this account's AI found where the rules couldn't tell (lib/relevance/ai-reading.ts)
  reading_v?: number | null; // by which version of the rules it was read; null: not yet, or it changed since
  reading_of?: number | null; // how long the words were that it was read from (lib/relevance/regular.ts)
  verdict?: "fit" | "review" | "out" | null; // is it for you (lib/relevance/judge.ts); null: not compared yet
  verdict_why?: string | null; // why it's out, or what to check
  verdict_code?: string | null; // what kind of reason that is (lib/relevance/judge.ts, REASONS)
  fit_parts?: string | null; // the parts of its fit
  created_at: string; // first time we saw it
  board: string | null;
  last_seen_at: string | null;
  closed_at: string | null; // set when the posting disappears from its source
}

export interface DraftRow {
  id: number;
  company_id: number;
  job_id: number | null;
  person_id: number | null;
  to_email: string | null;
  to_name: string | null;
  subject: string;
  body: string;
  kind: "first" | "followup";
  parent_id: number | null;
  status: DraftStatus;
  generated_by: string | null;
  message_id: string | null;
  error: string | null;
  sent_at: string | null;
  resume_path: string | null;
  sender_email: string | null; // which of your senders it goes out from (null = default)
  sender_name: string | null;
  provider: string | null; // brevo | gmail (your Gmail, through its app password) | smtp | hand (you sent it yourself)
  provider_ref: string | null; // Brevo batch id of a scheduled email (to cancel it)
  resume_variant: string | null; // which resume this email attaches (null = the one that fits the role)
  delivery: string | null; // what Brevo reports: sent | delayed | delivered | opened | clicked | spam | blocked | bounced
  delivery_at: string | null;
  delivery_note: string | null; // Brevo's reason for a bounce, block or delay
  reply_at: string | null; // when their reply reached your Gmail (found automatically)
  reply_from: string | null;
  reply_subject: string | null;
  reply_note: string | null; // an automatic answer (out of office, "thanks for applying")
  reply_snippet?: string | null; // the start of their reply (Replies page)
  reply_kind?: string | null; // interview, positive, info, rejection, auto, ooo, other
  reply_seen_at?: string | null; // when you read it in ColdDoor
  reply_message_id?: string | null;
  claim?: string | null; // the process that has it in hand while it's being sent (lib/send-state.ts)
  claimed_at?: string | null;
  outcome?: string | null; // "unknown": handed over, but no answer came back
  approved_by?: "you" | "auto" | null; // whose yes it goes by; null: from before that was written down
  held_at?: string | null; // when it was last held back before sending (lib/freshness.ts)
  created_at: string;
  updated_at: string;
}

export interface Settings {
  sender_name: string;
  sender_email: string;
  signature: string;
  daily_cap: number;
  delay_min_s: number;
  delay_max_s: number;
  allow_guessed: boolean;
  followup_days: number;
  auto_followups: boolean; // the autopilot writes and sends follow-ups (only while Gmail replies are checked)
  send_via: "brevo" | "gmail"; // which service sends your emails
  min_score: number;
  hn_threads: number; // how many monthly "Who is hiring?" threads to read
  yc_max_age_days: number;
  yc_max_companies: number; // how many of YC's hiring companies to read (all by default)
  board_max_age_days: number; // remote job boards: ignore posts older than this
  resume_path: string; // PDF attached to first emails sent from the app
  attach_resume: boolean;
  bcc_me: boolean; // Brevo also sends a hidden copy of each email to your own address
  automation_paused: boolean; // the Pause switch: the autopilot writes, approves and schedules nothing new
  automation_note: string; // why it's paused (by you, or automatically after bounces)
  tailor_resume: boolean; // make a tailored one-page resume for each application
  resume_mode: "versions" | "tailored" | "default"; // what first emails attach: your version for the role type, a generated one-pager, or your main resume
  gemini_model: string; // main model for drafts and research
  gemini_fallback_model: string; // used when the main model's free daily quota runs out
  gemini_tier: string; // "free" (Google's free tier: spaced out, no cost) or "paid" (billing on: faster, priced, monthly budget)
  gemini_monthly_usd: number; // paid tier: stop using Gemini for the month past this many US dollars (0 = no budget)
  gemini_daily_usd: number; // paid tier: the most Gemini may cost in any 24 hours, in US dollars (0 = only the monthly budget)
  claude_backup: boolean; // Claude writes when Gemini can't (needs a Claude key in Settings)
  claude_model: string; // which Claude model the backup uses
  claude_daily_usd: number; // Claude's spending limit for any 24 hours, in US dollars
  claude_monthly_usd: number; // Claude's budget for the calendar month, in US dollars (0 = only the 24-hour limit)
  auto_submit: boolean; // "Fill these for me" also submits an application when nothing is missing and there's no CAPTCHA (off until you switch it on)
  auto_consent: boolean; // the extension makes every choice for you: privacy and consent boxes, "I confirm this is true", "prefer not to say" (never agreements that give rights away)
  ai_form_answers: boolean; // the browser extension asks the AI to answer an application form's own questions
  forms_by_claude: boolean; // application forms are answered by Claude first (your Claude credits), Gemini when Claude can't
  apply_daily: boolean; // the extension starts today's list by itself once a day, while the browser is open
  apply_daily_hour: number; // from this hour (your time)
  job_max_age_days: number; // jobs posted longer ago than this are hidden (and never suggested), unless saved or applied
  ai_classify_replies: boolean; // replies the rules can't sort are sorted by Gemini (a few tokens each, never Claude)
  fetch_minutes: number; // owner: how often the scheduled refresh checks for new jobs (20, 30 or 60)
  linkedin_alert_emails: boolean; // read the job lists in your LinkedIn job-alert emails (Gmail, read-only)
  send_timing: string; // "smart": in each founder's working hours when their location is known; "immediate": as soon as the limits allow
  warmup: boolean; // ramp a new sender up to the daily cap over about ten days
  send_mode: "review" | "auto" | "draft" | "dryrun"; // auto: new drafts to trusted addresses are approved and scheduled; draft: never sends; dryrun: reports what auto would send, sends nothing
  auto_drafts_per_day: number; // how many new emails the daily run writes
  send_window_start: number; // hour, recipient's local time
  send_window_end: number;
  weekdays_only: boolean;
}
