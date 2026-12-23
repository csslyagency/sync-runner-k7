import { requireUser } from "@/lib/session";
import { HealthView } from "./view";

export const metadata = { title: "Health" };
export const dynamic = "force-dynamic";

export default async function HealthPage() {
  return <HealthView me={await requireUser()} />;
}
