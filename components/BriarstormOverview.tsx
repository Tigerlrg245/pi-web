"use client";

import { useEffect, useState } from "react";
import { MarkdownBody } from "./MarkdownBody";
import { isPlainActivation, sessionDeepLink } from "@/lib/session-links";
import styles from "./BriarstormOverview.module.css";

interface RunOverview {
  name: string;
  phase?: "running" | "starting" | "paused" | "stopped" | "done";
  nextTitle?: string;
  reason?: string;
  summary?: string;
  rounds: { id: string; title: string }[];
}

interface Props {
  jobId: string;
  runningSessionIds: ReadonlySet<string>;
  onSelectRound(id: string): boolean;
}

export function BriarstormOverview({ jobId, runningSessionIds, onSelectRound }: Props) {
  const [overview, setOverview] = useState<RunOverview>();
  const [error, setError] = useState<string>();
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const runningRound = overview?.rounds.some(round => runningSessionIds.has(round.id)) ?? false;

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(`/api/briarstorm/${encodeURIComponent(jobId)}`, { signal: controller.signal });
        if (!response.ok) throw new Error(response.status === 404 ? "This Briarstorm run could not be found." : "Could not load the run overview.");
        const data: RunOverview = await response.json();
        if (!controller.signal.aborted) {
          setOverview(data);
          setError(undefined);
        }
      } catch (err) {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Could not load the run overview.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [jobId, revision, runningRound]);

  const phase = overview?.phase;
  const status = phase === "done" ? "Completed"
    : phase === "paused" ? "Paused"
    : phase === "stopped" ? "Stopped"
    : runningRound ? "Running"
    : phase === "starting" ? "Last recorded: starting next round"
    : phase === "running" ? "Last recorded: running"
    : "Status not recorded";

  return (
    <section className={styles.scroll} aria-labelledby="briarstorm-heading">
      <div className={styles.content}>
        <header className={styles.header}>
          <div className={styles.headingRow}>
            <h1 id="briarstorm-heading">{overview?.name ?? "Briarstorm overview"}</h1>
            <button type="button" className={styles.refresh} disabled={loading} onClick={() => {
              setLoading(true);
              setRevision(value => value + 1);
            }}>Refresh</button>
          </div>
          {loading && !overview && <p role="status">Loading run overview…</p>}
          {error && <p role="alert">{error}</p>}
          {overview && (
            <>
              <p>{status} · {overview.rounds.length} {overview.rounds.length === 1 ? "round" : "rounds"}</p>
              {overview.reason && <p>{overview.reason}</p>}
              {overview.nextTitle && (phase === "starting" || phase === "running") && <p>Next: {overview.nextTitle}</p>}
            </>
          )}
        </header>
        {overview && (
          <>
            <section className={styles.section} aria-labelledby="briarstorm-summary">
              <h2 id="briarstorm-summary">Result</h2>
              {overview.summary
                ? <MarkdownBody>{overview.summary}</MarkdownBody>
                : <p>No cross-round summary was saved. The available transcripts are below.</p>}
            </section>
            <section className={styles.section} aria-labelledby="briarstorm-rounds">
              <h2 id="briarstorm-rounds">Rounds</h2>
              {overview.rounds.length ? (
                <ol className={styles.rounds}>
                  {overview.rounds.map(round => (
                    <li key={round.id}>
                      <a href={`/${sessionDeepLink(round.id)}`} onClick={(event) => {
                        if (isPlainActivation(event) && onSelectRound(round.id)) event.preventDefault();
                      }}>{round.title}</a>
                      {runningSessionIds.has(round.id) && <span className={styles.live}>Active turn</span>}
                    </li>
                  ))}
                </ol>
              ) : <p>No round transcripts are available.</p>}
            </section>
          </>
        )}
      </div>
    </section>
  );
}
