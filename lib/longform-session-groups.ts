import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import type { SessionInfo } from "./types";

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** Optional display-only index published by Briarstorm; never changes cwd or ancestry. */
export async function attachLongformGroups(sessions: SessionInfo[]): Promise<SessionInfo[]> {
  const index = await readFile(join(getAgentDir(), "briarstorm-session-groups.json"), "utf8")
    .then(raw => JSON.parse(raw) as unknown).catch(() => undefined);
  if (!index || typeof index !== "object" || Array.isArray(index)) return sessions;
  return sessions.map(session => {
    if (!Object.hasOwn(index, session.id)) return session;
    const entry = (index as Record<string, unknown>)[session.id];
    if (!entry || typeof entry !== "object") return session;
    const { jobId, name, title } = entry as Record<string, unknown>;
    if (typeof jobId !== "string" || !uuid.test(jobId) || typeof name !== "string" || !name.trim() ||
        name.length > 100 || typeof title !== "string" || !title.trim() || title.length > 350) return session;
    return { ...session, longformGroup: { jobId, name, title } };
  });
}
