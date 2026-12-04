import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

// The shipped daylight-helper is a prebuilt Mach-O, so whatever Mac last ran `swiftc`
// decides who can run it. A bare `swiftc -O` on an Apple Silicon Mac running the newest
// macOS produced an arm64-only, minos-26.0 binary — dyld then refused it on Intel Macs
// and on every older macOS, and since the helper is spawned lazily the only symptom
// users saw was "helper process exited" on every single tool call.
// Rebuild with scripts/build-helper.sh, never a bare swiftc.

const helper = join(dirname(fileURLToPath(import.meta.url)), "..", "daylight-helper");
const MAX_DEPLOYMENT_TARGET = 14; // must stay runnable on macOS well behind the newest

const darwin = process.platform === "darwin";

test("the shipped helper runs on both Mac architectures", { skip: !darwin && "macOS-only toolchain" }, () => {
  assert.ok(existsSync(helper), "daylight-helper must be committed — it is what npm ships");
  const archs = execFileSync("lipo", ["-archs", helper], { encoding: "utf8" }).trim().split(/\s+/);
  assert.ok(archs.includes("arm64"), `helper must carry an arm64 slice, got: ${archs.join(", ")}`);
  assert.ok(archs.includes("x86_64"), `helper must carry an x86_64 slice, got: ${archs.join(", ")}`);
});

test("the shipped helper targets a macOS old enough for real users", { skip: !darwin && "macOS-only toolchain" }, () => {
  const archs = execFileSync("lipo", ["-archs", helper], { encoding: "utf8" }).trim().split(/\s+/);
  for (const arch of archs) {
    const load = execFileSync("otool", ["-arch", arch, "-l", helper], { encoding: "utf8" });
    const minos = load.match(/LC_BUILD_VERSION[\s\S]{0,200}?minos\s+([0-9.]+)/)?.[1];
    assert.ok(minos, `${arch} slice must declare a deployment target`);
    assert.ok(
      Number.parseFloat(minos) <= MAX_DEPLOYMENT_TARGET,
      `${arch} slice targets macOS ${minos}; dyld refuses it below that, so keep it <= ${MAX_DEPLOYMENT_TARGET} (rebuild via scripts/build-helper.sh)`
    );
  }
});

test("the shipped helper keeps the stable codesign identity", { skip: !darwin && "macOS-only toolchain" }, () => {
  // The identifier scripts/build-helper.sh signs with, which safari_doctor checks. No permission depends on
  // its identifier: macOS checks them for the app the MCP client runs in, not for the helper (under launchd, see safari_doctor).
  // codesign prints the Identifier= line on stderr, not stdout.
  const res = spawnSync("codesign", ["-d", "--verbose=2", "--", helper], { encoding: "utf8" });
  const out = (res.stdout || "") + (res.stderr || "");
  assert.match(out, /Identifier=daylight-mcp\.helper/);
});

test("the shipped helper loads and answers instead of dying at launch", { skip: !darwin && "macOS-only toolchain" }, () => {
  // A dyld rejection surfaces as a non-zero exit with no stdout — exactly the
  // "helper process exited" report. Garbage in, structured error out, no Safari touched.
  const out = execFileSync(helper, [], { input: "not-json\n", encoding: "utf8", timeout: 10000 });
  assert.match(out, /"error"\s*:\s*"invalid input"/);
});

test("the shipped helper's menu bar item: a click stops; stopped, it says so and a click on it only opens its menu, whose one entry resumes; it names the agent and exits when the server goes away", { skip: !darwin && "macOS-only toolchain" }, async () => {
  // "press" stands in for a click on the item, "choose" for picking its menu's entry, and "title" prints the title
  // and, while stopped, the entry; without "show" nothing reaches the menu bar.
  const { spawn } = await import("node:child_process");
  const p = spawn(helper, ["--stop-button"], { stdio: ["pipe", "pipe", "ignore"], env: { ...process.env, DAYLIGHT_AGENT_NAME: " Research bot " } });
  let out = "";
  p.stdout.on("data", (c) => { out += c; });
  const exited = new Promise((resolve) => p.on("exit", (code) => resolve(code)));
  const kill = setTimeout(() => p.kill("SIGKILL"), 15000);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const printed = async (n) => { for (let i = 0; i < 200 && out.split("\n").length <= n; i++) await sleep(25); };
  const STOP = "title ■ Stop agent · Research bot", STOPPED = "title ■ Agent stopped · Research bot | ▶ Resume agent · Research bot";
  // a click stops; a second click right after (a double click) only opens the menu
  p.stdin.write("title\npress\ntitle\npress\n");
  await printed(3);
  await sleep(1100);
  // so does one a second or more later (the user clicks again to be safe); the menu's entry resumes, and while the
  // agent runs there is no menu to choose from
  p.stdin.write("press\nchoose\ntitle\nchoose\n");
  await printed(5);
  // the server says its agents are all held, then that one goes on
  p.stdin.write("stopped\ntitle\npress\nrunning\ntitle\npress\n");
  await printed(8);
  p.stdin.end();
  assert.equal(await exited, 0, "it exits once stdin closes");
  clearTimeout(kill);
  assert.equal(out, [STOP, "stop", STOPPED, "resume", STOP, STOPPED, STOP, "stop", ""].join("\n"));
});
