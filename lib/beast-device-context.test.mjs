import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

// Load the production TS with a stub for the tailscaled CLI. No service, model or peer is needed.
async function fixture(result) {
  const calls = [];
  const exportsFor = async (name, imports = {}) => {
    const source = await readFile(new URL(`./${name}.ts`, import.meta.url), "utf8");
    const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
    const exports = {};
    new Function("exports", "require", outputText)(exports, key => {
      assert.ok(Object.hasOwn(imports, key), key);
      return imports[key];
    });
    return exports;
  };
  const text = await exportsFor("device-label-text");
  const context = await exportsFor("beast-device-context", {
    "node:child_process": { execFile(file, args, options, cb) {
      calls.push({ file, args, options });
      const id = result[args[2]];
      queueMicrotask(() => id ? cb(null, JSON.stringify({ Node: { StableID: id } })) : cb(new Error("unknown")));
    } },
    "node:net": await import("node:net"),
    "./device-label-text": text,
  });
  const normalize = await exportsFor("normalize", { "./device-label-text": text });
  return { ...context, ...normalize, ...text, calls };
}

test("labels each submission by stable node, retains commands, strips the suffix for display", async () => {
  const previous = process.env.PI_WEB_TAILSCALE_DEVICE_LABELS;
  const { addBeastDeviceContext, normalizeToolCalls, calls } = await fixture({ "100.70.0.1": "pc", "fd7a:115c:a1e0::2": "laptop" });
  const headers = ip => new Headers(ip ? { "x-forwarded-for": ip } : {});
  const before = { type: "prompt", message: "Where should this go?" };
  try {
    delete process.env.PI_WEB_TAILSCALE_DEVICE_LABELS;
    assert.equal(await addBeastDeviceContext(before, headers("100.70.0.1")), before);
    process.env.PI_WEB_TAILSCALE_DEVICE_LABELS = '{"pc":"Windows PC","laptop":"Laptop"}';
    const [pc, laptop, unknown, failure] = await Promise.all([
      addBeastDeviceContext(before, headers("100.70.0.1")),
      addBeastDeviceContext({ ...before, streamingBehavior: "followUp" }, headers("fd7a:115c:a1e0::2")),
      addBeastDeviceContext(before, headers("100.70.0.1, 127.0.0.1")),
      addBeastDeviceContext(before, headers("100.70.0.3")),
    ]);
    assert.match(pc.message, /Windows PC\]$/);
    assert.match(laptop.message, /Laptop\]$/);
    assert.match(unknown.message, /Unknown\]$/);
    assert.match(failure.message, /Unknown\]$/);
    assert.equal(calls.length, 3);
    assert.ok(calls.every(call => call.options.timeout <= 1000 && call.args[0] === "whois"));
    for (const message of ["/skill:foo bar", "/compact", "!pwd"]) {
      const command = { type: "prompt", message };
      assert.equal(await addBeastDeviceContext(command, headers("100.70.0.1")), command);
    }
    assert.equal(normalizeToolCalls({ role: "user", content: pc.message }).content, before.message);
    const content = [{ type: "text", text: laptop.message }, { type: "image", data: "stub" }];
    assert.deepEqual(normalizeToolCalls({ role: "user", content }).content, [
      { type: "text", text: before.message }, content[1],
    ]);
    assert.match(content[0].text, /Laptop\]$/);
  } finally {
    if (previous === undefined) delete process.env.PI_WEB_TAILSCALE_DEVICE_LABELS;
    else process.env.PI_WEB_TAILSCALE_DEVICE_LABELS = previous;
  }
});
