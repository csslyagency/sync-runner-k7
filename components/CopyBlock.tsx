"use client";

import { useState } from "react";

export function CopyBlock({ label, text, rows = 4 }: { label: string; text: string; rows?: number }) {
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <div className="flex items-center justify-between">
        <span className="label mb-0">{label}</span>
        <button
          type="button"
          className="text-xs text-brand-600 hover:underline"
          onClick={() => void navigator.clipboard.writeText(text).then(() => (setCopied(true), setTimeout(() => setCopied(false), 1500)))}
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <textarea readOnly value={text} rows={rows} className="input mt-1 font-sans leading-relaxed sm:text-sm" />
    </div>
  );
}
