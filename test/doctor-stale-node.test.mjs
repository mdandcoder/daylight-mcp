#!/usr/bin/env node
/**
 * doctor warns when the server still runs a node binary that was deleted under it (a Homebrew
 * upgrade while a LaunchAgent daemon kept running), because no permission can be granted to it.
 *
 * And who it sends the macOS permissions to: the app the MCP client runs in, which is what macOS checks for
 * daylight-helper too, or under launchd node, and daylight-helper as well when a check still fails (which
 * process macOS checks there was never verified). It used to say "enable daylight-helper" for the app case, and
 * that the helper's codesign identifier keeps the Accessibility grant.
 *
 * Run:  node --test test/doctor-stale-node.test.mjs
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test, after } from "node:test";
import { staleNodeNote, cleanupHelper } from "../safari.js";
// safari.js starts its native helper when it loads; stop it, or this file never ends.
after(cleanupHelper);

test("a node binary that still exists gets no warning", () => {
  assert.equal(staleNodeNote("/opt/homebrew/Cellar/node/26.11.0/bin/node", () => true), null);
});

test("a deleted node binary gets a one-line warning that says to restart", () => {
  const note = staleNodeNote("/opt/homebrew/Cellar/node/26.9.0/bin/node", () => false);
  assert.match(note, /26\.9\.0\/bin\/node, which no longer exists/);
  assert.match(note, /Restart the server on the current node/);
  assert.doesNotMatch(note, /\n/);
});

test("the running test process's own node exists, so the default check is quiet", () => {
  assert.equal(staleNodeNote(), null);
});

test("doctor sends the permissions to the app the MCP client runs in, never to daylight-helper, and under launchd to node, then to daylight-helper too if a check still fails", async () => {
  const src = readFileSync(new URL("../safari.js", import.meta.url), "utf8");
  const at = src.indexOf("\nexport async function doctor(");
  const body = src.slice(at + 1, src.indexOf("\n}\n", at) + 2).replace(/^export /, "");
  // a Mac where nothing is granted yet; no AppleScript, helper or codesign runs
  const report = (ppid, id = "daylight-mcp.helper") => new Function("execFileAsync", "osascript", "_helperPreflight", "join", "__dirname",
    "staleNodeNote", "macosCompatNote", "allowUserTabs", "process", `${body}\nreturn doctor;`)(
    async (cmd) => { if (cmd === "codesign") return { stdout: "", stderr: `Identifier=${id}\n` }; if (cmd === "pgrep") return { stdout: "123\n" }; throw new Error(`no ${cmd}`); },
    async () => { throw new Error("execution error: Not authorized to send Apple events to Safari. (-1743)"); },
    async () => ({ accessibility: false, screenRecording: false }),
    (...parts) => parts.join("/"), "/pkg", () => null, () => ({ line: null }), () => false,
    { ppid, execPath: "/opt/homebrew/bin/node" })();
  const fixOf = (text, label) => { const lines = text.split("\n"); return lines[lines.findIndex((l) => l.includes(label)) + 1]; };
  const app = await report(4242);
  for (const label of ["Apple Events", "Accessibility", "Screen Recording"]) {
    assert.match(fixOf(app, label), /^ {3}→ .*the app your MCP client runs in \(Terminal, your editor or the agent app\), not daylight-helper/, label);
  }
  const launchd = await report(1, "daylight-helper-555549441c166aa237e130ddbe3d95629266ecaf");
  for (const label of ["Apple Events", "Accessibility", "Screen Recording"]) {
    assert.match(fixOf(launchd, label), /node at \/opt\/homebrew\/bin\/node \(this server runs under launchd\); if this check still fails after that, daylight-helper at \/pkg\/daylight-helper too/, label);
  }
  assert.match(launchd, /not daylight-mcp\.helper: a build that did not go through scripts\/build-helper\.sh/);
  for (const text of [app, launchd]) assert.doesNotMatch(text, /enable daylight-helper|grant won't persist|Accessibility grant/i);
  // without Screen Recording: the tools that fail, and no way around it that Daylight does not have (its extension)
  assert.match(app, /❌ Screen Recording \(screenshots\): NOT permitted — safari_screenshot, safari_screenshot_element and safari_save_pdf fail\n/);
  assert.doesNotMatch(app, /extension screenshots/i);
});
