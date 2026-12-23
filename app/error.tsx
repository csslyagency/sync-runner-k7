"use client";

import { Logo } from "@/components/Logo";
import { PageError } from "@/components/PageError";

/** When even the menu couldn't be made (accounts database not answering), and for the pages before signing in. */
export default function RootError(props: { error: unknown; retry: () => void }) {
  return (
    <main className="min-h-screen bg-canvas px-4 py-8">
      <Logo />
      <PageError {...props} />
    </main>
  );
}
