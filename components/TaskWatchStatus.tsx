"use client";

import { useEffect, useState } from "react";

type Watch = {
  id: string; target: string; source: "stormui" | "systemd";
  active: boolean; last?: string; stage?: string; delivery?: string;
  checkedAt?: number; sourceUpdatedAt?: number;
  progress?: number; progressLabel?: string; etaSeconds?: number; etaAt?: number; attention?: boolean;
};
type Snapshot = { items: Watch[]; publishedAt?: number };

function remaining(seconds: number) {
  const minutes = Math.ceil(seconds / 60);
  if (minutes <= 1) return "< 1 min";
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

function estimate(item: Watch, now: number, stale: boolean) {
  if (stale || item.attention || (item.checkedAt != null && now - item.checkedAt > 90)) return null;
  const seconds = item.etaAt != null ? item.etaAt - now : item.etaSeconds;
  return seconds != null && seconds >= 0 ? remaining(seconds) : null;
}

export function TaskWatchStatus({ sessionId }: { sessionId: string }) {
  const [data, setData] = useState<Snapshot>();
  const [unavailable, setUnavailable] = useState(false);
  const [now, setNow] = useState(() => Date.now()/1000);
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function update() {
      try {
        const res = await fetch(`/api/agent/${encodeURIComponent(sessionId)}/task-watches`, {
          signal: controller.signal, cache: "no-store",
        });
        if (!res.ok) throw new Error("Task status unavailable");
        const view = await res.json() as Snapshot;
        if (controller.signal.aborted) return;
        if (!Array.isArray(view.items)) throw new Error("Invalid watch snapshot");
        setData(view);
        setUnavailable(false);
      } catch {
        if (!controller.signal.aborted) setUnavailable(true);
      } finally {
        if (!controller.signal.aborted) {
          setNow(Date.now()/1000);
          timer = setTimeout(update, document.hidden ? 40_000 : 12_000);
        }
      }
    }
    void update();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [sessionId]);
  const live = data?.items.filter((item) => item.active) ?? [];
  if (!live.length) return null;
  const stale = unavailable || (data?.publishedAt != null && now - data.publishedAt > 90);
  const single = live.length === 1 ? live[0] : null;
  const eta = single && estimate(single, now, stale);
  return (
    <details className="mb-1.5 min-w-0 rounded-md border border-border text-xs text-text-muted">
      <summary className="cursor-pointer rounded-md px-2.5 py-1.5 hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2">
        <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5 align-middle">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
          <span>Watching {live.length} {single ? "task" : "tasks"}</span>
          {single && <span className="tabular-nums">· {single.progress == null ? "—%" : `${Math.round(single.progress*100)}%`} · ETA {eta ? `~${eta}` : "—"}</span>}
          {stale && <span>· status feed stale</span>}
        </span>
      </summary>
      <ul aria-label="Task watches" className="max-h-44 overflow-y-auto border-t border-border px-2.5">
        {live.map((item) => {
          const title = item.target.replace(/\.service$/, "");
          const state = item.last || "Waiting for first update";
          const taskEta = estimate(item, now, stale);
          const timestamp = item.sourceUpdatedAt ?? item.checkedAt;
          const old = item.active && item.checkedAt != null && now - item.checkedAt > 90;
          return (
            <li key={item.id} className="space-y-1 border-b border-border py-2 last:border-b-0">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                <span title={item.target} className="min-w-0 break-all font-medium text-text">{title}</span>
                <span className="capitalize">{state}</span>
              </div>
              <div className="flex flex-wrap gap-x-3 gap-y-0.5 tabular-nums">
                <span>{item.source === "stormui" ? "StormUI" : "systemd"}</span>
                {item.stage && item.stage !== item.last && <span className="break-all">{item.stage.replaceAll("_", " ")}</span>}
                {item.progress != null && <span>{item.progressLabel === "Work unit progress" ? `Work unit ${Math.round(item.progress*100)}%` : item.progressLabel}</span>}
                <span>{item.attention || old || stale ? "Waiting for a fresh status" : taskEta ? `Est. ${taskEta} remaining` : "No estimate yet"}</span>
                {timestamp != null && <time dateTime={new Date(timestamp*1000).toISOString()}>{item.sourceUpdatedAt != null ? "Updated" : "Checked"} {new Date(timestamp*1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</time>}
                {item.delivery === "pending" && <span>Pi wake pending</span>}
                {item.delivery === "failed" && <span>Pi wake failed</span>}
              </div>
              {item.active && item.progress != null && <progress max={1} value={item.progress} aria-label={item.progressLabel ?? "Progress"} className="h-1.5 w-full accent-current" />}
            </li>
          );
        })}
      </ul>
    </details>
  );
}
