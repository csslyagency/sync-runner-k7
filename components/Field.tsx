import type { ReactNode } from "react";

/** One labelled field of a form, with a line of help under it. */
export function Field({ label, hint, children, className = "" }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

/** Choices that can all be on at once, as pills; each is sent under `name` when it's on. */
export function PillChecks({ legend, name, options, on }: { legend: string; name: string; options: { id: string; label: string }[]; on: string[] }) {
  return (
    <fieldset>
      <legend className="label">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <label
            key={o.id}
            className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-line bg-white px-3 py-1.5 text-sm transition hover:border-brand-200 has-[:checked]:border-brand-200 has-[:checked]:bg-brand-50 has-[:checked]:text-brand-700"
          >
            <input type="checkbox" name={name} value={o.id} defaultChecked={on.includes(o.id)} className="accent-brand-600" />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
