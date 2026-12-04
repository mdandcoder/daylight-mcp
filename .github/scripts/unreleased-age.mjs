#!/usr/bin/env node
// How long a fix that is already on main has waited for a release.
// Prints age_hours=<n> for GITHUB_OUTPUT. 0 = nothing to release.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

/** The body of the [Unreleased] section only, without its heading or the release after it. */
export function unreleasedBody(changelog) {
  const start = changelog.search(/^## \[Unreleased\]\s*$/m);
  if (start === -1) return "";
  const rest = changelog.slice(start).replace(/^## \[Unreleased\]\s*$/m, "");
  const next = rest.search(/^## \[/m);
  return (next === -1 ? rest : rest.slice(0, next)).trim();
}

function git(...args) {
  return execFileSync("git", args, { encoding: "utf8" }).trim();
}

function main() {
  if (!unreleasedBody(readFileSync("CHANGELOG.md", "utf8"))) {
    console.log("age_hours=0");
    return;
  }
  // ponytail: the latest tag by date, not by semver; tags here are created in chronological order.
  let tag = null;
  try {
    tag = git("describe", "--tags", "--abbrev=0");
  } catch {
    /* a repository without tags */
  }
  const range = tag ? `${tag}..HEAD` : "HEAD";
  const since = (...paths) =>
    git("log", range, "--format=%cI", "--", ...paths)
      .split("\n")
      .filter(Boolean)
      .at(-1);

  // Fall back instead of reporting 0: [Unreleased] with content is always something unreleased,
  // and failing open here would silence the watcher in exactly the case it exists to catch.
  const oldest = since("CHANGELOG.md") ?? since() ?? (tag && git("log", "-1", "--format=%cI", tag));
  if (!oldest) {
    console.log("age_hours=0");
    return;
  }
  console.log(`age_hours=${Math.floor((Date.now() - Date.parse(oldest)) / 36e5)}`);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
