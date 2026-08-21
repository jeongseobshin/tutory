import { redirect } from "next/navigation";
import { homePathFor, requireViewer } from "@/lib/auth";

/** A single entry point the app can always redirect to; role decides the landing page. */
export default async function DashboardPage() {
  const viewer = await requireViewer();
  redirect(homePathFor(viewer.profile.role));
}
