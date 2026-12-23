"use client";

import { PageError } from "@/components/PageError";

/** A page behind sign-in that couldn't be made: the menu stays, so every other page is one tap away. */
export default function AppError(props: { error: unknown; retry: () => void }) {
  return <PageError {...props} />;
}
