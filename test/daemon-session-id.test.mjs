#!/usr/bin/env node
/**
 * The HTTP daemon's SESSION_ID survives a restart (it is kept in ~/.daylight-mcp/daemon-session-id), and stdio
 * processes never share one. The probe runs index.js's own _daemonSessionId() with HOME set to a temporary
 * directory, without starting the server.
 *
 * Run:  node --test test/daemon-session-id.test.mjs
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const probe = `
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
const OWNERSHIP_DIR = join(homedir(), ".daylight-mcp");
${readFileSync(new URL("../index.js", import.meta.url), "utf8").match(/function _daemonSessionId\(\)[\s\S]*?\n}\n/)[0]}
process.stdout.write(_daemonSessionId());
`;

test("the HTTP daemon keeps its session id across restarts, and stdio processes each get their own", (t) => {
  const home = mkdtempSync(join(tmpdir(), "daylight-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const run = (env) =>
    execFileSync(process.execPath, ["--input-type=module", "-e", probe], { env: { ...process.env, HOME: home, ...env }, encoding: "utf8" });

  const http1 = run({ SAFARI_MCP_HTTP: "1" });
  assert.match(http1, /^[0-9a-f]{8}$/, "http id shape");
  assert.ok(existsSync(join(home, ".daylight-mcp", "daemon-session-id")), "http mode persists the id");
  assert.equal(run({ SAFARI_MCP_HTTP: "1" }), http1, "http id must survive a daemon restart");
  assert.notEqual(run({ SAFARI_MCP_HTTP: "" }), run({ SAFARI_MCP_HTTP: "" }), "stdio ids must stay per-process");
});
