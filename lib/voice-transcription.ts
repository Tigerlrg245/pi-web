import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { open, realpath } from "node:fs/promises";
import path from "node:path";

const AUDIO_PATH = /^\.pi-chat-inbox\/upload-[a-z0-9]+\/voice-note\.(ogg|weba|m4a)$/i;
const MAX_BYTES = 16 * 1024 * 1024;
const gate = globalThis as typeof globalThis & { __piVoiceTranscriptionActive?: boolean };

// No project imports, shell, credentials or model download. Send bytes over stdin
// so the decoder never receives a path or URL chosen by the browser.
const WHISPER = `
import io, json, resource, sys
resource.setrlimit(resource.RLIMIT_AS, (3 * 1024**3, 3 * 1024**3))
from faster_whisper import WhisperModel
from faster_whisper.audio import decode_audio
clip = decode_audio(io.BytesIO(sys.stdin.buffer.read()))
if not 0 < len(clip) <= 16000 * 306:
    raise ValueError('Invalid audio duration')
if not clip.any():
    print(json.dumps(''))
    sys.exit(0)
model = WhisperModel(sys.argv[1], device='cpu', compute_type='int8', cpu_threads=2, local_files_only=True)
segments, _ = model.transcribe(clip, vad_filter=True, beam_size=3)
print(json.dumps(' '.join(s.text.strip() for s in segments), ensure_ascii=True))
`;

export function voiceNotePath(value: unknown): string {
  if (typeof value !== "string" || !AUDIO_PATH.test(value)) throw new Error("Invalid voice note path");
  return value;
}

export async function transcribeVoiceNote(cwd: string, relative: string): Promise<string> {
  const python = process.env.PI_WEB_WHISPER_PYTHON;
  const model = process.env.PI_WEB_WHISPER_MODEL;
  if (!python || !model || !path.isAbsolute(python) || !path.isAbsolute(model) || process.platform !== "linux") {
    throw new Error("Local Whisper is not configured on this Pi Web server");
  }
  if (gate.__piVoiceTranscriptionActive) throw new Error("Whisper is busy. Try sending the recording again shortly.");
  gate.__piVoiceTranscriptionActive = true;
  try {
    const filename = path.join(await realpath(cwd), voiceNotePath(relative));
    if (await realpath(filename) !== filename) throw new Error("Voice note cannot be a linked file");
    const file = await open(filename, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    let bytes: Buffer;
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.size <= 0 || stat.size > MAX_BYTES) throw new Error("Invalid voice note file size");
      bytes = Buffer.alloc(stat.size);
      const { bytesRead } = await file.read(bytes, 0, bytes.length, 0);
      if (bytesRead !== bytes.length) throw new Error("Voice note changed while reading");
    } finally {
      await file.close();
    }
    return await new Promise<string>((resolve, reject) => {
      const child = execFile(python, ["-I", "-c", WHISPER, model], {
        cwd: "/", timeout: 90_000, killSignal: "SIGKILL", maxBuffer: 128 * 1024,
        env: { NODE_ENV: "production", HF_HUB_OFFLINE: "1", OMP_NUM_THREADS: "2", OPENBLAS_NUM_THREADS: "1" },
      }, (error, stdout) => {
        if (error) { reject(new Error("Local Whisper could not transcribe this recording")); return; }
        try {
          const result: unknown = JSON.parse(stdout);
          if (typeof result !== "string") throw new Error("Invalid Whisper response");
          resolve(result.trim());
        } catch (invalid) { reject(invalid); }
      });
      child.stdin?.on("error", () => { /* execFile reports worker failures */ });
      child.stdin?.end(bytes);
    });
  } finally {
    gate.__piVoiceTranscriptionActive = false;
  }
}
