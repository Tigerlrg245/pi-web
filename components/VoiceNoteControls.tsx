import { useEffect, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import type { useVoiceNote } from "@/hooks/useVoiceNote";

export type VoiceNote = ReturnType<typeof useVoiceNote>;

const secondary = "inline-flex min-h-11 items-center rounded-lg px-2 text-sm text-text-muted hover:bg-bg-hover hover:text-text disabled:opacity-50";
const primary = "inline-flex min-h-11 items-center rounded-lg bg-[var(--accent)] px-3 text-sm font-semibold text-[var(--accent-contrast)] hover:brightness-110 disabled:opacity-50";

function timeLabel(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function VoiceNoteMic({ voice, size }: { voice: VoiceNote; size: number }) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      title={t("voice.record")}
      aria-label={t("voice.record")}
      disabled={voice.state !== "idle" || Boolean(voice.note)}
      onClick={() => void voice.start()}
      className="inline-flex shrink-0 items-center justify-center rounded-lg text-text-muted hover:bg-bg-hover hover:text-text disabled:opacity-50"
      style={{ width: size, height: size }}
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
        <rect x="9" y="2" width="6" height="13" rx="3" />
        <path d="M5 10v2a7 7 0 0 0 14 0v-2m-7 9v3m-3 0h6" />
      </svg>
    </button>
  );
}

function VoiceNotePlayback({ file }: { file: File }) {
  const { t } = useI18n();
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    const url = URL.createObjectURL(file);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return (
    <div className="flex min-w-0 grow flex-wrap items-center gap-x-2">
      <audio aria-label={t("voice.preview")} className="h-10 min-w-0 flex-1 basis-36" controls preload="metadata" src={src} />
      {src && <a className={secondary} href={src} download={file.name}>{t("voice.download")}</a>}
    </div>
  );
}

export function VoiceNoteDraft({ voice, sendDisabled }: { voice: VoiceNote; sendDisabled: boolean }) {
  const { t } = useI18n();
  const { state, note, failure } = voice;
  if (state === "idle" && !note && !failure) return null;
  const processing = state === "uploading" || state === "transcribing";
  const status = state === "permission" ? t("voice.opening") : state === "recording" ? t("voice.recording")
    : state === "stopping" ? t("voice.finishing") : state === "uploading" ? t("voice.uploading")
      : state === "transcribing" ? t("voice.transcribing") : undefined;
  const warning = failure === "unavailable" ? t("voice.unavailable") : failure === "permission" ? t("voice.permission")
    : failure === "record" ? t("voice.recordFailed") : failure === "upload" ? t("voice.uploadFailed")
      : failure === "transcribe" ? t("voice.transcribeFailed") : undefined;
  return (
    <div className="mb-2 min-w-0 shrink-0 rounded-lg border border-[var(--border)] bg-[var(--bg-panel)] px-2 text-sm text-[var(--text)]">
      <div className="flex flex-wrap items-center justify-between gap-x-2 py-1">
        {note && <VoiceNotePlayback file={note.file} />}
        {status && <span role="status">{status}</span>}
        {state === "recording" && <span className="mr-auto tabular-nums" aria-hidden="true">{timeLabel(voice.seconds)}</span>}
        {state === "recording" && <button type="button" className={secondary} onClick={voice.stop}>{t("voice.stop")}</button>}
        {note && <div className="ml-auto flex flex-wrap items-center gap-x-1">
          <button type="button" className={secondary} disabled={processing} onClick={voice.discard}>{t("voice.discard")}</button>
          <button type="button" className={primary} disabled={sendDisabled || processing} onClick={() => void voice.send()}>{t("voice.send")}</button>
        </div>}
      </div>
      {note && sendDisabled && <p className="pb-2 text-text-muted">{t("voice.wait")}</p>}
      {warning && <p className="pb-2 text-[var(--text)]" role="alert">{warning}</p>}
    </div>
  );
}
