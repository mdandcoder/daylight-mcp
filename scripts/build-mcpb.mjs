#!/usr/bin/env node
// Builds daylight.mcpb, the one-click install for Claude Desktop: the files npm publishes, their production
// dependencies from package-lock.json, an icon and a manifest, packed with the MCPB CLI.
//   node scripts/build-mcpb.mjs [out dir]     (default: the repository root)
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.resolve(process.argv[2] || root);
const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
const work = mkdtempSync(path.join(tmpdir(), "daylight-mcpb-"));
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: ["ignore", "inherit", "inherit"] });
try {
  const tgz = execFileSync("npm", ["pack", "--silent", "--pack-destination", work], { cwd: root, encoding: "utf8" }).trim().split("\n").pop();
  run("tar", ["-xzf", path.join(work, tgz), "-C", work], work);
  const dir = path.join(work, "package");
  copyFileSync(path.join(root, "package-lock.json"), path.join(dir, "package-lock.json"));
  run("npm", ["ci", "--omit=dev", "--ignore-scripts", "--no-audit", "--no-fund"], dir);
  copyFileSync(path.join(root, "media", "icon.png"), path.join(dir, "icon.png"));
  const manifest = {
    manifest_version: "0.3",
    name: pkg.name,
    display_name: "Daylight",
    version: pkg.version,
    description: "See and stop your AI agent in Safari.",
    long_description: pkg.description,
    author: { name: pkg.author, url: pkg.homepage },
    repository: { type: "git", url: pkg.repository.url.replace(/^git\+/, "") },
    homepage: pkg.homepage,
    license: pkg.license,
    icon: "icon.png",
    keywords: pkg.keywords,
    server: { type: "node", entry_point: "index.js", mcp_config: { command: "node", args: ["${__dirname}/index.js"] } },
    compatibility: { platforms: ["darwin"], runtimes: { node: pkg.engines.node } },
  };
  writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  run("npx", ["-y", "@anthropic-ai/mcpb@2.1.2", "validate", path.join(dir, "manifest.json")], dir);
  run("npx", ["-y", "@anthropic-ai/mcpb@2.1.2", "pack", dir, path.join(out, "daylight.mcpb")], dir);
} finally {
  rmSync(work, { recursive: true, force: true });
}
