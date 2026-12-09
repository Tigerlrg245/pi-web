import { attachLongformGroups, readLongformOverview } from "@/lib/longform-session-groups";
import { getRpcSessionInfos } from "@/lib/rpc-manager";
import { listSessionSummaries, mergeSessionLists } from "@/lib/session-reader";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ jobId: string }> }) {
  const { jobId } = await params;
  const headers = { "Cache-Control": "no-store" };
  const missing = () => Response.json({ error: "Run not found" }, { status: 404, headers });
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(jobId)) return missing();

  const [persisted, overview] = await Promise.all([listSessionSummaries(), readLongformOverview(jobId)]);
  const catalogue = await attachLongformGroups(mergeSessionLists(persisted, getRpcSessionInfos()));
  const rounds = catalogue
    .filter(session => session.longformGroup?.jobId === jobId)
    .sort((a, b) => a.created.localeCompare(b.created) || a.id.localeCompare(b.id))
    .map(round => ({ id: round.id, title: round.longformGroup!.title }));
  if (!overview && rounds.length === 0) return missing();

  const groupName = catalogue.find(session => session.longformGroup?.jobId === jobId)?.longformGroup?.name;
  return Response.json({ ...overview, name: overview?.name || groupName || "Briarstorm run", rounds }, { headers });
}
