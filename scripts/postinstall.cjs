#!/usr/bin/env node
// Daylight — postinstall: codesign helper + next steps
// The message is skipped in CI and with DAYLIGHT_SILENT_INSTALL=1 (or safari-mcp's SAFARI_MCP_SILENT_INSTALL=1).

const path = require("path");
const { execFileSync, spawnSync } = require("child_process");
const fs = require("fs");

const c = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  cyan: "\x1b[36m",
  yellow: "\x1b[33m",
};

// Re-sign daylight-helper with the identifier it ships with, `daylight-mcp.helper`, when a build gave it
// another one (a bare swiftc signs with a one-off identifier such as
// `daylight-helper-555549441c166aa237e130ddbe3d95629266ecaf`); safari_doctor checks it. No permission depends
// on its identifier: macOS checks Accessibility, Automation and Screen Recording for the app your MCP client
// runs in (Terminal, your editor or the agent app), never for the helper. Under launchd they go to node, and
// to the helper too if a check still fails (safari_doctor shows which).
const STABLE_ID = "daylight-mcp.helper";
function readHelperId(helper) {
  try {
    // The Identifier= line is only emitted with --verbose, and on stderr.
    const result = spawnSync("codesign", ["-d", "--verbose=2", "--", helper], { encoding: "utf8" });
    const output = (result.stdout || "") + (result.stderr || "");
    const match = output.split("\n").find((l) => l.startsWith("Identifier="));
    return match ? match.trim() : "";
  } catch { return ""; }
}
function ensureCodesign() {
  if (process.platform !== "darwin") return;
  const helper = path.join(__dirname, "..", "daylight-helper");
  if (!fs.existsSync(helper)) return;
  try {
    // Check current identifier; only re-sign if it doesn't already match.
    const current = readHelperId(helper);
    if (current.includes(STABLE_ID)) return;
    const entitlements = path.join(__dirname, "..", "daylight-helper.entitlements");
    const codesignArgs = ["-s", "-", "-f", "--identifier", STABLE_ID];
    if (fs.existsSync(entitlements)) codesignArgs.push("--entitlements", entitlements);
    codesignArgs.push(helper);
    execFileSync("codesign", codesignArgs, { stdio: ["ignore", "ignore", "pipe"] });
    // Verify the re-sign actually took, and say so when it did not.
    const after = readHelperId(helper);
    if (!after.includes(STABLE_ID)) {
      process.stderr.write(
        `\n${c.yellow}⚠ Daylight: could not re-sign daylight-helper with the stable identifier.${c.reset}\n` +
        `  Now: ${after || "(unknown)"}\n` +
        `  The helper still runs, and no permission depends on it. To match the shipped build:\n` +
        `  ${c.dim}codesign -s - -f --identifier ${STABLE_ID} --entitlements daylight-helper.entitlements "${helper}"${c.reset}\n` +
        `  then run the safari_doctor tool to verify.\n`
      );
    }
  } catch (e) {
    process.stderr.write(
      `\n${c.yellow}⚠ Daylight: codesign step failed${c.reset} — ${(e.message || "").split("\n")[0]}\n` +
      `  The helper still runs ad-hoc signed, and no permission depends on its identifier.\n` +
      `  The safari_doctor tool shows its signature; re-sign manually if you want it to match the shipped build.\n`
    );
  }
}
ensureCodesign();

if (process.env.CI || process.env.DAYLIGHT_SILENT_INSTALL === "1" || process.env.SAFARI_MCP_SILENT_INSTALL === "1") process.exit(0);

const msg = `
${c.bold}${c.cyan}Daylight installed${c.reset} ${c.dim}— your real Safari for AI agents, with a visible overlay${c.reset}

${c.bold}Next steps:${c.reset}
  1. Enable Safari → Settings → Developer → ${c.yellow}Allow JavaScript from Apple Events${c.reset}
  2. Add to your MCP client config:
     ${c.dim}{ "mcpServers": { "daylight": { "command": "npx", "args": ["-y", "daylight-mcp"] } } }${c.reset}
  3. ${c.bold}For the native_* tools${c.reset}: allow ${c.yellow}Accessibility${c.reset} in System Settings → Privacy & Security
     for the app your MCP client runs in (Terminal, your editor or the agent app), not for daylight-helper.
     Under launchd, allow it for node, and for daylight-helper too if native input still fails;
     the safari_doctor tool shows which check fails.
`;

try { process.stdout.write(msg); } catch { /* ignore */ }
