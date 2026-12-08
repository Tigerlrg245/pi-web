import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

const MAX_SECONDS = 300;
const MAX_BYTES = 16 * 1024 * 1024;
const formats = ["audio/ogg;codecs=opus", "audio/webm;codecs=opus", "audio/mp4"];
const extensions: Record<string, string> = { "audio/ogg": "ogg", "audio/webm": "weba", "audio/mp4": "m4a" };

type Note = { file: File; upload?: Promise<string> };
type Failure = "unavailable" | "permission" | "record" | "upload" | "transcribe";
type State = "idle" | "permission" | "recording" | "stopping" | "uploading" | "transcribing";
type Capture = { stop: () => void };

// Like the text draft cache, this is tab-local and survives opening another chat.
// A recorded file is never associated with a different composer on return.
const notes = new Map<string, Note>();
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
function setNote(key: string, note?: Note) {
  if (note) notes.set(key, note);
  else notes.delete(key);
  for (const listener of listeners) listener();
}
const serverSnapshot = () => undefined;

export function useVoiceNote(
  key: string | undefined,
  upload: ((file: File) => Promise<string>) | undefined,
  // False means the current composer isn't in a state where it can send.
  submit: (path: string) => Promise<boolean>,
) {
  const note = useSyncExternalStore(subscribe, () => key ? notes.get(key) : undefined, serverSnapshot);
  const [state, setState] = useState<State>("idle");
  const [failure, setFailure] = useState<Failure>();
  const [seconds, setSeconds] = useState(0);
  const current = useRef<{ submit: typeof submit } | null>(null);
  const request = useRef<object | null>(null);
  const capture = useRef<Capture | null>(null);

  useLayoutEffect(() => {
    current.current = { submit };
  }, [key, submit]);
  useLayoutEffect(() => {
    setState("idle");
    setFailure(undefined);
    return () => {
      current.current = null;
      request.current = null;
      capture.current?.stop();
      capture.current = null;
    };
  }, [key]);

  useEffect(() => {
    if (!note && state !== "recording" && state !== "stopping") return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [note, state]);

  const start = useCallback(async () => {
    if (!key || request.current || capture.current || notes.has(key)) return;
    setFailure(undefined);
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setFailure("unavailable");
      return;
    }
    const token = {};
    request.current = token;
    setState("permission");
    let stream: MediaStream | undefined;
    const release = () => stream?.getTracks().forEach((track) => track.stop());
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (request.current !== token) { release(); return; }
      const mimeType = formats.find((format) => MediaRecorder.isTypeSupported(format));
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      const chunks: Blob[] = [];
      let bytes = 0;
      let ended = false;
      let interval = 0;
      let deadline = 0;
      const started = performance.now();
      const isCurrent = () => request.current === token;
      const stop = () => {
        if (ended || recorder.state === "inactive") return;
        if (isCurrent()) setState("stopping");
        recorder.stop();
        release();
      };
      const stopIfHidden = () => { if (document.hidden) stop(); };
      recorder.ondataavailable = ({ data }) => {
        if (data.size && bytes + data.size <= MAX_BYTES) { chunks.push(data); bytes += data.size; }
        else if (data.size) stop();
      };
      const finalize = () => {
        if (ended) return;
        ended = true;
        release();
        window.clearInterval(interval);
        window.clearTimeout(deadline);
        document.removeEventListener("visibilitychange", stopIfHidden);
        const type = (recorder.mimeType || chunks[0]?.type || "").split(";")[0].toLowerCase();
        const ext = extensions[type];
        if (bytes && ext) {
          const file = new File(chunks, `voice-note.${ext}`, { type });
          setNote(key, { file });
        }
        if (!isCurrent()) return;
        capture.current = null;
        request.current = null;
        setFailure(bytes && ext ? undefined : "record");
        setState("idle");
      };
      recorder.onstop = finalize;
      recorder.onerror = () => { if (recorder.state !== "inactive") stop(); };
      recorder.start(500);
      capture.current = { stop };
      document.addEventListener("visibilitychange", stopIfHidden);
      setSeconds(0);
      setState("recording");
      interval = window.setInterval(() => setSeconds(Math.floor((performance.now() - started) / 1000)), 250);
      deadline = window.setTimeout(stop, MAX_SECONDS * 1000);
      stopIfHidden();
    } catch (error) {
      release();
      if (request.current !== token) return;
      request.current = null;
      setState("idle");
      setFailure(error instanceof DOMException && error.name === "NotAllowedError" ? "permission" : "record");
    }
  }, [key]);

  const send = useCallback(async () => {
    if (!key || !note || !upload || request.current || notes.get(key) !== note) return;
    const token = {};
    request.current = token;
    setFailure(undefined);
    setState("uploading");
    let uploaded = false;
    try {
      // Cache the successful upload. Returning to a chat after switching away
      // doesn't upload the same audio again, and never sends to the new chat.
      note.upload ??= upload(note.file).catch((error) => { note.upload = undefined; throw error; });
      const path = await note.upload;
      if (request.current !== token || !current.current) return;
      uploaded = true;
      setState("transcribing");
      // An accepted submission still belongs to this key even if the user
      // navigates away during transcription; retries of that file are idempotent.
      if (await current.current.submit(path) && notes.get(key) === note) setNote(key);
    } catch {
      if (request.current === token) setFailure(uploaded ? "transcribe" : "upload");
    } finally {
      if (request.current === token) {
        request.current = null;
        setState("idle");
      }
    }
  }, [key, note, upload]);

  return {
    note, state, failure, seconds, start, send,
    stop: () => capture.current?.stop(),
    discard: () => {
      if (request.current || !key) return;
      setFailure(undefined);
      setNote(key);
    },
  };
}
