import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import type { SessionInfo } from "./types";

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const phases = ["running", "starting", "paused", "stopped", "done"] as const;

async function readRecord(path: string): Promise<Record<string, unknown> | undefined> {
  const value: unknown = await readFile(path, "utf8").then(raw => JSON.parse(raw)).catch(() => undefined);
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
}

function overviewFields(record: Record<string, unknown>) {
  const { phase, session, nextTitle, reason, summary } = record;
  return {
    phase: phases.find(p => p === phase),
    session: typeof session === "string" && uuid.test(session) ? session : undefined,
    nextTitle: typeof nextTitle === "string" ? nextTitle.slice(0, 350) : undefined,
    reason: typeof reason === "string" ? reason.slice(0, 500) : undefined,
    summary: phase === "done" && typeof summary === "string" ? summary.slice(0, 16000) : undefined,
  };
}

/** Only these display fields leave the server. Never serialize the controller job. */
export async function readLongformOverview(jobId: string) {
  if (!uuid.test(jobId)) return;
  const [receipt, legacy] = await Promise.all([
    readRecord(join(getAgentDir(), "briarstorm-overviews", jobId+".json")),
    readRecord(join(homedir(), ".local/state/briarstorm-longform/job.json")),
  ]);
  const current = legacy?.id === jobId ? legacy : undefined;
  const source = current ?? receipt;
  if (!source) return;
  const name = source.groupName ?? source.name;
  const next = current?.next;
  return {
    ...overviewFields({ ...source, nextTitle: next && typeof next === "object" && "title" in next ? next.title : source.nextTitle }),
    name: typeof name === "string" ? name.slice(0, 100) : undefined,
  };
}

/** Optional display-only index published by Briarstorm; never changes cwd or ancestry. */
export async function attachLongformGroups(sessions: SessionInfo[]): Promise<SessionInfo[]> {
  const index = await readRecord(join(getAgentDir(), "briarstorm-session-groups.json"));
  if (!index) return sessions;
  return sessions.map(session => {
    if (!Object.hasOwn(index, session.id)) return session;
    const entry = index[session.id];
    if (!entry || typeof entry !== "object") return session;
    const { jobId, name, title } = entry as Record<string, unknown>;
    if (typeof jobId !== "string" || !uuid.test(jobId) || typeof name !== "string" || !name.trim() ||
        name.length > 100 || typeof title !== "string" || !title.trim() || title.length > 350) return session;
    return { ...session, longformGroup: { jobId, name, title } };
  });
}
