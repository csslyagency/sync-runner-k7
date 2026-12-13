import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Native SQLite driver must stay outside the server bundle.
  serverExternalPackages: ["libsql", "@sparticuz/chromium", "puppeteer-core", "imapflow"],
  // Local single-user tool: keep the dev indicator out of screenshots.
  devIndicators: false,
  // Serverless Chromium (résumé PDFs on Vercel) and the print font must ship with the functions.
  outputFileTracingIncludes: {
    "/**": ["./node_modules/@sparticuz/chromium/bin/**", "./node_modules/@fontsource/arimo/files/arimo-latin-*.woff2"],
  },
  // LinkedIn and résumé PDFs are uploaded through server actions (default limit is 1 MB).
  experimental: {
    serverActions: { bodySizeLimit: "10mb" },
    // Pages seen in the last 30 s open instantly from the browser's cache (actions still refresh them);
    // loading skeletons are reused for 3 minutes, so a click shows the page's shape at once.
    staleTimes: { dynamic: 30, static: 180 },
  },
};

export default nextConfig;
