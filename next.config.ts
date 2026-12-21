import type { NextConfig } from "next";

const nextConfig: NextConfig = {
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
