import { notFound, redirect } from "next/navigation";
import { longformOverviewLink } from "@/lib/session-links";

export default async function LegacyBriarstormLink({ params }: { params: Promise<{ jobId: string }> }) {
  const { jobId } = await params;
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(jobId)) notFound();
  redirect(longformOverviewLink(jobId));
}
