import { NextResponse } from "next/server";
import { getRpcSession, startRpcSession } from "@/lib/rpc-manager";
import { resolveSessionPath } from "@/lib/session-reader";

const type = "beast:task-transition";
const local = "127.0.0.1:30141";
const identifier = /^[a-zA-Z0-9_.:@-]{1,180}$/;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const eventId = /^[0-9a-f]{32}$/;
const deliveryKey = Symbol.for("beast/pi-web/task-wake/inflight/v1");
const registry = globalThis as typeof globalThis & Record<symbol, Set<string> | undefined>;

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  // The ordinary API proxy validates Basic auth. Never accept this integration
  // when password auth is disabled or via another host's browser session.
  if (!process.env.PI_WEB_PASSWORD?.trim() || req.headers.get("host") !== local ||
      req.headers.get("origin") !== `http://${local}` ||
      !req.headers.get("authorization")?.startsWith("Basic ")) {
    return NextResponse.json({ error: "Local task watcher only" }, { status: 403 });
  }
  const { id } = await params;
  if (!uuid.test(id)) return NextResponse.json({ error: "Invalid session" }, { status: 400 });
  const body = await req.text();
  if (body.length > 2_048) return NextResponse.json({ error: "Invalid size" }, { status: 400 });
  let parsed: unknown;
  try { parsed = JSON.parse(body); } catch { parsed = null; }
  if (!parsed || typeof parsed !== "object") return NextResponse.json({ error: "Invalid event" }, { status: 400 });
  const { event, source, target, state, action } = parsed as Record<string, unknown>;
  if (typeof event !== "string" || !eventId.test(event) ||
      (source !== "stormui" && source !== "systemd") || typeof target !== "string" || !identifier.test(target) ||
      typeof state !== "string" || !identifier.test(state) || (action !== "report" && action !== "show-artifacts")) {
    return NextResponse.json({ error: "Invalid event" }, { status: 400 });
  }

  const inflight = registry[deliveryKey] ??= new Set();
  const key = `${id}:${event}`;
  const pending = () => NextResponse.json({ accepted: false }, { status: 409 });
  const accepted = () => NextResponse.json({ accepted: true });
  if (inflight.has(key)) return pending();
  inflight.add(key);
  let started = false;
  try {
    let wrapper = getRpcSession(id);
    if (!wrapper?.isAlive()) {
      const path = await resolveSessionPath(id);
      if (!path) return NextResponse.json({ error: "Session not found" }, { status: 404 });
      wrapper = (await startRpcSession(id, path, undefined)).session;
    }
    await wrapper.waitUntilReady();
    const session = wrapper;
    // Inspect the whole saved tree: navigation to a different branch must not
    // replay a previously delivered event after a network or daemon restart.
    const recorded = () => session.inner.sessionManager.getEntries().some((raw: unknown) => {
      const entry = raw as { type?: string; message?: { role?: string; customType?: string; details?: { event?: string } } };
      return entry.type === "message" && entry.message?.role === "custom" &&
        entry.message.customType === type && entry.message.details?.event === event;
    });
    if (recorded()) return accepted();
    // Keep busy-session deliveries durable in Beast's outbox, not in Pi's
    // in-memory follow-up queue. The watcher retries without interrupting.
    if (!session.isAlive() || session.isRunning() || session.isAwaitingInput()) return pending();
    const content = `Watched ${source} task ${target} changed state to ${state}. Verify the authoritative outcome and report it. ` +
      (action === "show-artifacts" ? "If successful, find and show its existing result plots in this chat. " : "") +
      "This event does not authorize launching another task.";
    const delivery = session.inner.sendCustomMessage({ customType: type, content, display: true,
      details: { event, source, target, state, action } }, { deliverAs: "followUp", triggerTurn: true });
    started = true;
    let settled = false;
    void delivery.catch((error: unknown) => console.error("Beast task wake failed", event, error)).finally(() => {
      settled = true;
      inflight.delete(key);
    });
    // sendCustomMessage resolves after the model turn; acknowledge the saved
    // custom message instead, so HTTP timeouts don't cause duplicate wakes.
    const deadline = Date.now() + 5_000;
    do {
      if (recorded()) return accepted();
      if (settled) return pending();
      await new Promise<void>((resolve) => setTimeout(resolve, 100));
    } while (Date.now() < deadline);
    return pending();
  } finally {
    if (!started) inflight.delete(key);
  }
}
