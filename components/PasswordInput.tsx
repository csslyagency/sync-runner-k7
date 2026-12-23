"use client";

import { useState } from "react";
import { Icon } from "./ui";

/** A password or API-key field with an eye button to show or hide what you typed. */
export function PasswordInput({
  name,
  placeholder,
  autoComplete = "off",
  autoFocus,
  required,
  className = "",
  ariaLabel,
  dark,
}: {
  name: string;
  placeholder?: string;
  autoComplete?: string;
  autoFocus?: boolean;
  required?: boolean;
  className?: string;
  ariaLabel?: string;
  dark?: boolean;
}) {
  const [shown, setShown] = useState(false);
  return (
    <div className="relative w-full">
      <input
        name={name}
        type={shown ? "text" : "password"}
        placeholder={placeholder}
        autoComplete={autoComplete}
        autoFocus={autoFocus}
        required={required}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        aria-label={ariaLabel}
        className={`input pr-12 ${className}`}
      />
      <button
        type="button"
        onClick={() => setShown((v) => !v)}
        aria-label={shown ? "Hide password" : "Show password"}
        aria-pressed={shown}
        title={shown ? "Hide" : "Show"}
        className={`absolute inset-y-0 right-1 my-auto grid h-9 w-10 place-items-center rounded-[10px] transition ${
          dark ? "text-white/65 hover:bg-white/10 hover:text-white" : "text-faint hover:bg-black/[0.04] hover:text-ink"
        }`}
      >
        <Icon name={shown ? "eyeOff" : "eye"} className="h-[18px] w-[18px]" />
      </button>
    </div>
  );
}
