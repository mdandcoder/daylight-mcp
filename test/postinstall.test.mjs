#!/usr/bin/env node
/**
 * postinstall prints its next steps unless DAYLIGHT_SILENT_INSTALL=1, safari-mcp's SAFARI_MCP_SILENT_INSTALL=1
 * or a CI environment says not to, and the MCP config in them is README's (it printed "args": ["daylight-mcp"]). The test runs a copy with no daylight-helper next to it, so it re-signs nothing.
 *
 * Run:  node --test test/postinstall.test.mjs
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

test("postinstall stays quiet with DAYLIGHT_SILENT_INSTALL=1 or SAFARI_MCP_SILENT_INSTALL=1, and prints its next steps otherwise", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "daylight-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "scripts"));
  const script = join(dir, "scripts", "postinstall.cjs");
  copyFileSync(new URL("../scripts/postinstall.cjs", import.meta.url), script);
  const env = { ...process.env };
  for (const name of ["CI", "DAYLIGHT_SILENT_INSTALL", "SAFARI_MCP_SILENT_INSTALL"]) delete env[name];
  const run = (extra) => execFileSync(process.execPath, [script], { env: { ...env, ...extra }, encoding: "utf8" });
  const said = run({});
  assert.match(said, /Daylight installed/);
  // the MCP config it prints starts the server as README's does
  const args = readFileSync(new URL("../README.md", import.meta.url), "utf8").match(/"args": (\[[^\]]*\])/)[1];
  assert.equal(args, '["-y", "daylight-mcp"]');
  assert.ok(said.includes(`"args": ${args}`), said);
  assert.equal(run({ DAYLIGHT_SILENT_INSTALL: "1" }), "");
  assert.equal(run({ SAFARI_MCP_SILENT_INSTALL: "1" }), "");
});
