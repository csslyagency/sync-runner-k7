import { Logo } from "@/components/Logo";
import { PageMissing } from "@/components/PageMissing";

export const metadata = { title: "Not found" };

/** An address the app doesn't have. */
export default function NotFound() {
  return (
    <main className="min-h-screen bg-canvas px-4 py-8">
      <Logo />
      <PageMissing />
    </main>
  );
}
