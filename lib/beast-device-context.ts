import { execFile } from "node:child_process";
import { isIP } from "node:net";
import { isDeviceLabel, withDeviceLabel } from "./device-label-text";
import type { DeviceLabel } from "./device-label-text";

// This Beast-local feature assumes a loopback-only listener behind Tailscale
// Serve, which overwrites X-Forwarded-For with its actual tailnet peer IP.
// It must never be used for authentication or authorization.
function servePeer(headers: Headers): string | undefined {
  const raw = headers.get("x-forwarded-for")?.trim() || "";
  const ip = raw.replace(/^::ffff:/i, "");
  const version = isIP(ip);
  const [a, b] = ip.split(".").map(Number);
  if (version === 4 && a === 100 && b >= 64 && b < 128) return ip;
  if (version === 6 && /^fd7a:115c:a1e0:/i.test(ip)) return ip;
}

function lookupDevice(ip: string): Promise<string | undefined> {
  return new Promise(resolve => {
    execFile("/usr/bin/tailscale", ["whois", "--json", ip],
      { timeout: 600, maxBuffer: 128 * 1024 }, (error, stdout) => {
        if (error) return resolve(undefined);
        try {
          const id = JSON.parse(stdout)?.Node?.StableID;
          resolve(typeof id === "string" ? id : undefined);
        } catch { resolve(undefined); }
      });
  });
}

export async function addBeastDeviceContext<T extends Record<string, unknown>>(
  command: T, headers: Headers,
): Promise<T> {
  const config = process.env.PI_WEB_TAILSCALE_DEVICE_LABELS;
  if (!config || !["prompt", "steer", "follow_up"].includes(String(command.type))
      || typeof command.message !== "string" || command.message.trimStart().startsWith("/")
      || command.message.trimStart().startsWith("!")) return command;
  let labels: Record<string, unknown>;
  try {
    labels = JSON.parse(config);
    if (!labels || typeof labels !== "object" || Array.isArray(labels)) return command;
  } catch { return command; }
  const ip = servePeer(headers);
  const id = ip ? await lookupDevice(ip) : undefined;
  const match = id && Object.hasOwn(labels, id) ? labels[id] : undefined;
  const label: DeviceLabel = isDeviceLabel(match) ? match : "Unknown";
  return { ...command, message: withDeviceLabel(command.message, label) };
}
