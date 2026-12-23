import { PageMissing } from "@/components/PageMissing";

export const metadata = { title: "Not found" };

/** A job, company, client or proposal that isn't there (or isn't yours): said inside the app, menu and all. */
export default function NotFound() {
  return <PageMissing />;
}
