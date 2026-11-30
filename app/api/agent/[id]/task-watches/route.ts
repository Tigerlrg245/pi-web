import { readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const headers = { "Cache-Control": "private, no-store" };

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!uuid.test(id)) return NextResponse.json({ items: [] }, { headers });
  const path = join(process.env.XDG_STATE_HOME || join(homedir(), ".local", "state"),
    "beast-task-watch", "pi-web", `${id}.json`);
  try {
    const info = await stat(path);
    if (!info.isFile() || info.size > 64 * 1024) throw new Error("Invalid watcher snapshot");
    return NextResponse.json(JSON.parse(await readFile(path, "utf8")), { headers });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return NextResponse.json({ items: [] }, { headers });
    return NextResponse.json({ error: "Task watch status unavailable" }, { status: 503, headers });
  }
}
