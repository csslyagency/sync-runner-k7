import Link from "@/components/Link";
import { Logo, LogoMark } from "@/components/Logo";
import { Icon, type IconName } from "@/components/ui";

const POINTS: { icon: IconName; title: string; body: string }[] = [
  { icon: "target", title: "Startups hiring right now", body: "Fresh roles from thousands of company job boards, YC and Hacker News, ranked against your profile." },
  { icon: "mail", title: "The founder to write to", body: "Founders' emails found for you, and a personal email written in your voice." },
  { icon: "clock", title: "Sent at a good hour", body: "From your own Gmail, in each founder's working hours. Replies spotted, follow-ups automatic." },
];

/** A decorative preview of the dashboard (clearly marked as an example). */
function PreviewCard() {
  const bars = [28, 44, 36, 58, 50, 72, 64, 82, 70, 92, 78, 100];
  return (
    <div className="float-slow relative w-[340px] rounded-2xl border border-white/10 bg-white/[0.06] p-4 shadow-[0_30px_80px_-30px_rgba(0,0,0,0.8)] backdrop-blur-xl">
      <div className="flex items-center justify-between">
        <p className="text-[13px] font-semibold text-white/80">This week</p>
        <span className="rounded-full border border-white/15 px-2 py-0.5 text-[11px] font-medium text-white/50">Example</span>
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2">
        {[
          ["Sent", "128"],
          ["Replies", "14"],
          ["Interviews", "3"],
        ].map(([k, v]) => (
          <div key={k} className="rounded-xl bg-white/[0.06] px-3 py-2">
            <p className="text-[11px] text-white/50">{k}</p>
            <p className="text-[19px] font-semibold tracking-tight">{v}</p>
          </div>
        ))}
      </div>
      <div className="mt-3 flex h-16 items-end gap-1.5" aria-hidden>
        {bars.map((h, i) => (
          <span key={i} className="flex-1 rounded-t-[4px] bg-gradient-to-t from-[#5b42f3] to-[#67e8f9]" style={{ height: `${h}%`, opacity: 0.35 + (i / bars.length) * 0.65 }} />
        ))}
      </div>
    </div>
  );
}

/** The sign-in and sign-up pages: a brand panel with a preview on wide screens, the form beside it. */
export function AuthShell({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <div className="aurora-auth min-h-screen text-white">
      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgba(255,255,255,0.035)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.035)_1px,transparent_1px)] bg-[size:36px_36px] [mask-image:radial-gradient(700px_480px_at_30%_30%,#000,transparent_75%)]" />
      <div className="relative mx-auto grid min-h-screen max-w-6xl grid-cols-1 lg:grid-cols-[1.1fr_1fr]">
        <section className="hidden flex-col justify-between gap-10 px-10 py-12 lg:flex">
          <Logo dark size={40} />
          <div className="rise">
            <h2 className="max-w-md text-[42px] font-semibold leading-[1.06] tracking-tight">
              Open doors at startups{" "}
              <span className="bg-gradient-to-r from-[#c4b8ff] via-[#a5f3fc] to-[#67e8f9] bg-clip-text text-transparent">hiring right now</span>.
            </h2>
            <p className="mt-4 max-w-md text-[16px] leading-relaxed text-white/60">
              ColdDoor finds the roles, finds the founder, writes the email and sends it from your Gmail. You just reply.
            </p>
            <ul className="mt-8 space-y-4">
              {POINTS.map((p) => (
                <li key={p.title} className="flex max-w-md gap-3.5">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/[0.07] text-[#a5f3fc]">
                    <Icon name={p.icon} className="h-[18px] w-[18px]" />
                  </span>
                  <span>
                    <span className="block text-[15px] font-semibold">{p.title}</span>
                    <span className="block text-[14px] leading-relaxed text-white/55">{p.body}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <PreviewCard />
        </section>

        <section className="flex items-center justify-center px-4 py-10 sm:px-8">
          <div className="rise w-full max-w-sm">
            <div className="mb-8 flex flex-col items-center text-center lg:items-start lg:text-left">
              <span className="lg:hidden">
                <LogoMark size={56} />
              </span>
              <h1 className="mt-5 text-[30px] font-semibold tracking-tight lg:mt-0">{title}</h1>
              <p className="mt-1.5 text-[15px] text-white/60">{subtitle}</p>
            </div>
            {children}
            <p className="mt-6 flex items-center justify-center gap-1.5 text-[12px] text-white/40 lg:justify-start">
              <Icon name="shield" className="h-3.5 w-3.5" /> Your data lives in its own database. Keys are stored encrypted.
              <Link href="/privacy" className="ml-1 font-medium text-white/55 underline decoration-white/20 underline-offset-4 hover:text-white">
                Privacy
              </Link>
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}

export const authInput =
  "border-white/15 bg-white/[0.07] text-white placeholder:text-white/35 focus:border-[#a5f3fc] focus:shadow-[0_0_0_4px_rgba(103,232,249,0.18)]";
export const authCard =
  "space-y-4 rounded-3xl border border-white/10 bg-white/[0.06] p-6 shadow-[0_30px_80px_-30px_rgba(0,0,0,0.8)] backdrop-blur-xl";
