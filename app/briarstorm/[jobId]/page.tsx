import { notFound } from "next/navigation";
import { MarkdownBody } from "@/components/MarkdownBody";
import { I18nProvider } from "@/hooks/useI18n";
import { attachLongformGroups, readLongformOverview } from "@/lib/longform-session-groups";
import { getRpcSessionInfos, getRunningRpcSessionIds } from "@/lib/rpc-manager";
import { listSessionSummaries, mergeSessionLists } from "@/lib/session-reader";
import { longformOverviewLink, sessionDeepLink } from "@/lib/session-links";
import styles from "./overview.module.css";

export const dynamic = "force-dynamic";

export default async function BriarstormOverview({ params }: { params: Promise<{ jobId: string }> }) {
  const { jobId } = await params;
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(jobId)) notFound();

  const [persisted, overview] = await Promise.all([listSessionSummaries(), readLongformOverview(jobId)]);
  const catalogue = await attachLongformGroups(mergeSessionLists(persisted, getRpcSessionInfos()));
  const rounds = catalogue.filter(session => session.longformGroup?.jobId === jobId)
    .sort((a, b) => a.created.localeCompare(b.created) || a.id.localeCompare(b.id));
  if (!overview && rounds.length === 0) notFound();

  const name = overview?.name || rounds[0]?.longformGroup?.name || "Briarstorm run";
  const running = new Set(getRunningRpcSessionIds());
  const phase = overview?.phase;
  const runningRound = rounds.some(round => running.has(round.id));
  const status = phase === "done" ? "Completed"
    : phase === "paused" ? "Paused"
    : phase === "stopped" ? "Stopped"
    : runningRound ? "Running"
    : phase === "starting" ? "Last recorded: starting next round"
    : phase === "running" ? "Last recorded: running"
    : "Status not recorded";

  return (
    <main className={styles.scroll}>
      <div className={styles.content}>
        <nav className={styles.nav} aria-label="Run navigation">
          <a href="/">Pi Web</a>
          <a href={longformOverviewLink(jobId)}>Refresh overview</a>
        </nav>
        <header className={styles.header}>
          <h1>{name}</h1>
          <p>{status} · {rounds.length} {rounds.length === 1 ? "round" : "rounds"}</p>
          {overview?.reason && <p>{overview.reason}</p>}
          {overview?.nextTitle && (phase === "starting" || phase === "running") &&
            <p>Next: {overview.nextTitle}</p>}
        </header>
        <section className={styles.section} aria-labelledby="briarstorm-summary">
          <h2 id="briarstorm-summary">Result</h2>
          {overview?.summary
            ? <I18nProvider><MarkdownBody>{overview.summary}</MarkdownBody></I18nProvider>
            : <p>No cross-round summary was saved. The available transcripts are below.</p>}
        </section>
        <section className={styles.section} aria-labelledby="briarstorm-rounds">
          <h2 id="briarstorm-rounds">Rounds</h2>
          {rounds.length > 0 ? (
            <ol className={styles.rounds}>
              {rounds.map(round => (
                <li key={round.id}>
                  <a href={`/${sessionDeepLink(round.id)}`}>{round.longformGroup!.title}</a>
                  {running.has(round.id) && <span className={styles.live}>Active turn</span>}
                </li>
              ))}
            </ol>
          ) : <p>No round transcripts are available.</p>}
        </section>
      </div>
    </main>
  );
}
