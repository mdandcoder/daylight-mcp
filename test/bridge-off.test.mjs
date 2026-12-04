#!/usr/bin/env node
/**
 * Daylight keeps the Safari extension bridge off: the overlay and its Stop reach the page through
 * AppleScript, so every page action has to go that way too. A server must not listen on the
 * bridge ports, and must not proxy its commands through another server (an upstream safari-mcp,
 * say) that holds the bridge port with an extension connected.
 *
 * Both run on free ports, never the production bridge ports.
 *
 * Run:  node --test test/bridge-off.test.mjs
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

test("no test starts a server on the production bridge ports", () => {
  // `npm test` in any session could otherwise take 9224 from a running server.
  for (const dir of ["test", "tests"]) {
    for (const name of readdirSync(new URL(`../${dir}/`, import.meta.url))) {
      if (!/\.m?js$/.test(name)) continue;
      const source = readFileSync(new URL(`../${dir}/${name}`, import.meta.url), "utf8");
      if (!/spawn\([^)]*["']index\.js["']/.test(source)) continue;
      assert.match(source, /SAFARI_MCP_BRIDGE_PORT/, `${dir}/${name} spawns index.js on the default bridge port`);
      assert.match(source, /SAFARI_MCP_BRIDGE_WS_PORT/, `${dir}/${name} spawns index.js on the default WebSocket port`);
    }
  }
});

async function freePort() {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = /** @type {import("node:net").AddressInfo} */ (server.address());
  server.close();
  await once(server, "close");
  return port;
}

test("the server never binds the bridge ports, proxies through another server's bridge, or touches the bridge's token files", { timeout: 30_000 }, async (t) => {
  // Another server holding the bridge port, with an extension connected: a secondary would ask
  // it /proxy-check and then send it every command through /proxy-command.
  const asked = [];
  const primary = createHttpServer((req, res) => {
    asked.push(`${req.method} ${req.url}`);
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ extensionConnected: true, profileMatch: true }));
  });
  primary.listen(0, "127.0.0.1");
  await once(primary, "listening");
  const bridgePort = /** @type {import("node:net").AddressInfo} */ (primary.address()).port;
  const wsPort = await freePort();

  // Its own home: the token files must not appear there, and its state (the banner's, here: the
  // banner is on) goes to Daylight's own directory, not the ~/.safari-mcp an installed safari-mcp uses.
  const home = mkdtempSync(join(tmpdir(), "daylight-home-"));
  const { SAFARI_PROFILE: _profile, SAFARI_MCP_HTTP: _http, SAFARI_MCP_QUIET: _quiet, ...parentEnv } = process.env;
  const child = spawn(process.execPath, ["index.js"], {
    cwd: process.cwd(),
    env: { ...parentEnv, HOME: home, SAFARI_MCP_BRIDGE_PORT: String(bridgePort), SAFARI_MCP_BRIDGE_WS_PORT: String(wsPort) },
    stdio: ["pipe", "pipe", "pipe"],
  });
  // Also when the test times out with the server unanswered, which skips the finally below.
  t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM"); });
  let stderr = "";
  child.stderr.on("data", (chunk) => { stderr += chunk.toString(); });
  try {
    const answered = once(child.stdout, "data");
    child.stdin.write(`${JSON.stringify({
      jsonrpc: "2.0", id: 1, method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "bridge-off-test", version: "0" } },
    })}\n`);
    await answered;
    // A secondary checks for a primary 2 s after startup.
    await new Promise((resolve) => setTimeout(resolve, 3000));

    assert.deepEqual(asked, [], "the server asked another server's bridge to carry its commands");
    // Trying to listen on the held port would have logged "HTTP port … in use"; a bind, "listening on port".
    assert.doesNotMatch(stderr, /in use|listening on port|extension host|proxy/i);
    const ws = createServer();
    ws.listen(wsPort, "127.0.0.1");
    await once(ws, "listening");
    ws.close();

    assert.deepEqual(readdirSync(home).filter((name) => name.startsWith(".safari-mcp")), [],
      "the server created the bridge's token files, or used safari-mcp's state directory");
    assert.ok(existsSync(join(home, ".daylight-mcp", "last-banner")), "the banner's state is not in ~/.daylight-mcp");
  } finally {
    if (child.exitCode === null) {
      const exited = once(child, "exit");
      child.kill("SIGTERM");
      await exited;
    }
    primary.close();
    rmSync(home, { recursive: true, force: true });
  }
});

// ---------- what the bridge being off means for the paths that would use it ----------

const index = readFileSync(new URL("../index.js", import.meta.url), "utf8");
function load(names, deps) {
  const source = names.map((name) => {
    const at = index.search(new RegExp(`\\n(?:async )?function ${name}\\(`));
    assert.ok(at >= 0, `index.js declares ${name}`);
    return index.slice(at + 1, index.indexOf("\n}\n", at) + 2);
  }).join("\n");
  return new Function(...Object.keys(deps), `${source}\nreturn { ${names.join(", ")} };`)(...Object.values(deps));
}

test("nothing waits for an extension that cannot connect (native_click asks on every call)", { timeout: 5_000 }, async () => {
  const { _waitForVerifiedProfileExtension, _tabLocusFromExtension } = load(["_waitForVerifiedProfileExtension", "_tabLocusFromExtension"], {
    _BRIDGE_OFF: true, _extensionConnected: false, _profileExtensionVerified: false, _primaryHasExtension: false,
    sendToExtension: async () => { throw new Error("the extension was asked"); },
    SESSION_ID: "daemon", currentSessionId: () => "s1",
  });
  const started = Date.now();
  assert.equal(await _waitForVerifiedProfileExtension(30_000), false);
  assert.equal(await _tabLocusFromExtension(), null);
  assert.ok(Date.now() - started < 200, `the bridge-off answers took ${Date.now() - started} ms`);
});

test("a receipt is refused before it touches the session's tab", () => {
  const touched = [];
  const { _explicitReceipt } = load(["_receiptToken", "_receiptNeedsExtension", "_explicitReceipt"], {
    _BRIDGE_OFF: true, _receiptAliases: new Map(),
    safari: { setActiveTabFromExtension: (...args) => touched.push(["setActiveTabFromExtension", ...args]) },
    _getActiveReceipt: () => "", _setActiveReceipt: (receipt) => touched.push(["setActiveReceipt", receipt]),
  });
  assert.deepEqual(_explicitReceipt({}), {});
  assert.deepEqual(_explicitReceipt({ receipt: "" }), {});
  for (const receipt of ["R".repeat(30), `https://a.example/#mcp-tab=${"x".repeat(24)}`]) {
    assert.throws(() => _explicitReceipt({ receipt }), /^Error: Tab safety: Daylight has no tab receipts .*no tab was touched/);
  }
  assert.deepEqual(touched, [], "a receipt cleared the session's tab marker");
});

test("no tool description tells the agent to pass a receipt", () => {
  const tools = [...index.matchAll(/server\.tool\(\n {2}"(\w+)",\n {2}("(?:[^"\\]|\\.)*"|`[^`]*`)/g)];
  assert.equal(tools.length, (index.match(/server\.tool\(/g) || []).length, "a tool's description was not found");
  for (const [, name, description] of tools) assert.doesNotMatch(description, /receipt/i, `${name}'s description`);
  const params = [...index.matchAll(/(?:receipt|url): z\.string\(\)\.optional\(\)\.describe\(("(?:[^"\\]|\\.)*")\)/g)]
    .map((m) => JSON.parse(m[1])).filter((d) => /receipt/i.test(d));
  assert.ok(params.length >= 40);
  for (const description of params) assert.equal(description, "Omit it: Daylight has no tab receipts and refuses a call that passes one");
});
