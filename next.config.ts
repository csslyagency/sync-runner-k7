import type { NextConfig } from "next";

const dev = process.env.NODE_ENV === "development";

/**
 * What a browser may do on ColdDoor's pages. Everything they need comes from ColdDoor itself, so nothing
 * else is let in: no outside scripts, styles, pictures or connections, no frames (nobody can lay this app
 * under a page of theirs), and forms only go back to it. Next starts its pages with small scripts written
 * into them, hence 'unsafe-inline'; what strangers wrote (job posts, emails) is only ever shown as text.
 */
const PAGES = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self'${dev ? " ws:" : ""}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");
const EVERYWHERE = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      { source: "/:path*", headers: EVERYWHERE },
      { source: "/((?!api/).*)", headers: [{ key: "Content-Security-Policy", value: PAGES }] },
      // files and answers: the browser's own PDF viewer must still open the PDFs among them
      { source: "/api/:path*", headers: [{ key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'none'; form-action 'none'" }] },
    ];
  },
  // Native SQLite driver must stay outside the server bundle.
  serverExternalPackages: ["libsql", "@sparticuz/chromium", "puppeteer-core", "imapflow"],
  // Local single-user tool: keep the dev indicator out of screenshots.
  devIndicators: false,
  // Serverless Chromium (65 MB) and the print font ship with the PDF route only. In every page's function
  // they made the first visit after a quiet spell slow: Vercel loads the whole function before it answers.
  outputFileTracingIncludes: {
    "/api/print": ["./node_modules/@sparticuz/chromium/bin/**", "./node_modules/@fontsource/arimo/files/arimo-latin-*.woff2"],
  },
  // LinkedIn and résumé PDFs are uploaded through server actions (default limit is 1 MB).
  experimental: {
    serverActions: { bodySizeLimit: "10mb" },
    // Pages seen in the last 3 minutes open instantly from the browser's memory, with no internet
    // needed. Anything you do (every button) clears it, and new jobs arrive every 20 minutes at most.
    staleTimes: { dynamic: 180, static: 180 },
  },
};

export default nextConfig;
