#!/usr/bin/env node
/**
 * What the docs promise about Stop and about macOS permissions has to match the code:
 *  - The overlay runs in the page's own JavaScript world: page scripts can reach it, and before the server
 *    has read a Stop, they can still make it go unseen. So README and SECURITY never claim that page scripts
 *    cannot see the overlay or cannot release a Stop, unless they say which Stop (one the server has read), and
 *    they point to the menu bar Stop for pages you do not trust. A fake Resume click brings the dialog, also
 *    before the server has read the Stop: the docs said it cancelled the Stop with no dialog.
 *  - They describe the menu bar item, with its Stop and its Resume, and the dialog that confirms a Resume
 *    pressed on the page.
 *  - A bare Stop check follows a cue the page could not run or answered with something else, not one it did
 *    not answer in time: SECURITY, the CHANGELOG and the overlay's header promised it for every such cue.
 *  - macOS checks Accessibility, Automation and Screen Recording for the app the MCP client runs in, never for
 *    daylight-helper: the docs, safari_doctor, the helper's own messages and postinstall say so alike.
 *    safari_doctor said "enable daylight-helper", and postinstall that the helper's identifier keeps the
 *    Accessibility grant; safari.js's comments said the helper held the grants. Under launchd, which process
 *    macOS checks was never verified for Daylight (safari-mcp's history reports that the helper's own Screen
 *    Recording grant counted there), yet the docs said macOS checks node and never the helper. Now node gets
 *    them, and daylight-helper too if a check still fails.
 *  - No tool description describes safari-mcp's extension path, which Daylight turns off: safari_eval_file
 *    said "extension-first" and safari_reload_extension "Hot-reload the Safari MCP Bridge extension", and
 *    safari_list_frames and safari_evaluate's `frame` offered frames, then said to check the extension.
 *  - The docs say when the Resume dialog comes (when the agent next acts) and that a Resume pressed before the
 *    server has read the Stop needs it too; README points to HTTP mode's Stop; SECURITY says a menu bar Stop ends
 *    with the server; and DAYLIGHT_VISUAL=0 keeps a new tab in the background wherever DAYLIGHT_SHOW_TAB=0 is said to.
 *
 * Run:  node --test test/doc-claims.test.mjs
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
const DOCS = { "README.md": read("README.md"), "SECURITY.md": read("SECURITY.md") };
// sentences, with markdown line breaks inside a paragraph joined
const sentences = (md) => md.replace(/([^\n])\n(?=[^\n])/g, "$1 ").split(/(?<=[.!?])\**\s+|\n+/);

test("README and SECURITY never claim page scripts cannot see the overlay or release a Stop", () => {
  for (const [file, md] of Object.entries(DOCS)) {
    for (const s of sentences(md)) {
      const aboutPages = /\bpages?\b|\bscripts?\b|page code/i.test(s);
      if (/\b(page scripts?|page code|pages?|scripts?)\s+(\w+\s+){0,3}(can['’]?t|cannot|can not|never)\s+(\w+\s+){0,2}(see|read|reach|detect|find|touch)\b[^.]*\boverlay\b|invisible to (the )?page/i.test(s)) assert.fail(`${file}: ${s}`);
      if (aboutPages && /\b(can['’]?t|cannot|can not|does not|doesn['’]t|never|no way to)\s+(\w+\s+){0,2}(release|cancel|lift)\b[^.]*\bStop\b/i.test(s) && !/\bread\b/i.test(s)) {
        assert.fail(`${file} says a page cannot release a Stop without saying which one (a Stop the server has read): ${s}`);
      }
    }
  }
});

test("they describe the menu bar Stop and its Resume, the Resume dialog, and what a fake Resume does, also before the server reads a Stop", () => {
  for (const [file, md] of Object.entries(DOCS)) {
    for (const words of [/■ Stop agent/, /▶ Resume agent/, /menu bar/, /macOS dialog/, /Keep stopped/, /DAYLIGHT_AGENT_NAME/]) assert.match(md, words, `${file} lacks ${words}`);
    const fake = sentences(md).filter((s) => /fake[ds]? (the )?(Resume )?click|Resume click (it|a page) fakes/i.test(s));
    assert.ok(fake.some((s) => /\bdialog\b/.test(s) && !/no dialog/i.test(s)), `${file} does not say that a fake Resume click brings the dialog`);
    for (const s of fake) assert.doesNotMatch(s, /cancels|no dialog/i, `${file}: a fake Resume click no longer cancels a Stop with no dialog: ${s}`);
    assert.ok(sentences(md).some((s) => /(server has not read|before the server has read)/i.test(s) && /go unseen|let that Stop go/i.test(s)), `${file} does not say that a page can still lose a Stop the server has not read`);
    assert.ok(sentences(md).some((s) => /do not trust/i.test(s) && /menu bar Stop/i.test(s)), `${file} does not point to the menu bar Stop for pages you do not trust`);
  }
});

test("the docs, safari_doctor, the helper and postinstall send the macOS permissions to the same place", () => {
  const sources = { ...DOCS, "safari.js": read("safari.js"), "daylight-helper.swift": read("daylight-helper.swift"), "scripts/postinstall.cjs": read("scripts/postinstall.cjs") };
  for (const [file, text] of Object.entries(sources)) {
    assert.doesNotMatch(text, /enable daylight-helper|Grant Accessibility to daylight-helper|grant (won't|will not) persist|keys? (the )?(Accessibility )?grants? (to|by) (that|the|this) identifier|grant is keyed to the identifier|permission granted for safari-mcp's helper|TCC-granted|lacks Screen Recording|no Screen Recording grant|no grant of its own/i, file);
    assert.match(text, /the app your MCP client runs in/, file);
    assert.match(text, /launchd/, file);
  }
  assert.doesNotMatch(read("CHANGELOG.md").split("\n# safari-mcp history")[0], /permission granted for safari-mcp's helper|keys? the Accessibility grant/i, "CHANGELOG 0.1.0");
});

test("SECURITY, the CHANGELOG and the overlay's header say which cues the bare Stop check follows: not one the page did not answer in time", () => {
  const texts = { "SECURITY.md": DOCS["SECURITY.md"], "CHANGELOG.md": read("CHANGELOG.md").split("\n# safari-mcp history")[0],
    "visual-cursor.mjs": read("visual-cursor.mjs").split("\nimport ")[0].replace(/\n\/\/\s*/g, " ") };
  for (const [file, text] of Object.entries(texts)) {
    assert.doesNotMatch(text, /cannot (run or )?answer is followed by a bare Stop check/, file);
    assert.match(text, /could not run\b[^.]*\bbare Stop check/, file);
    assert.match(text, /does not answer in time is not asked again/, file);
  }
});

test("no tool description describes the extension path Daylight turns off, or names the server Safari MCP", () => {
  const index = read("index.js");
  const tools = [...index.matchAll(/server\.tool\(\s*"([a-z_0-9]+)",\s*("(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`)/g)];
  assert.equal(tools.length, [...index.matchAll(/server\.tool\(\s*"/g)].length, "a tool description this test cannot read");
  for (const [, name, description] of tools) assert.doesNotMatch(description, /extension-first|Hot-reload|Safari MCP/i, name);
});

test("safari_list_frames and safari_evaluate's `frame` say they need the extension Daylight does not use, and send no one to connect it", () => {
  const index = read("index.js");
  assert.doesNotMatch(index, /Check the extension is connected|cannot enumerate frames\. Check safari_doctor|Needed for cross-origin iframes|Pass the frameId/);
  assert.match(index.match(/server\.tool\(\s*"safari_list_frames",\s*"((?:[^"\\]|\\.)*)"/)[1], /extension bridge is off/);
  assert.match(DOCS["README.md"].split("### No Safari extension")[1].split("\n## ")[0], /cross-origin frames/);
});

test("the docs say when the Resume dialog comes, also for a Resume before the server read the Stop, where HTTP mode's Stop is, that a menu bar Stop ends with the server, and which settings keep a new tab back", () => {
  for (const [file, md] of Object.entries(DOCS)) {
    assert.ok(sentences(md).some((s) => /dialog/.test(s) && /when the agent next acts/.test(s)), `${file} does not say the dialog comes when the agent next acts`);
    assert.ok(sentences(md).some((s) => /Resume pressed before the server has read/.test(s) && /\bdialog too\b/.test(s)), `${file} does not say a Resume before the server read the Stop needs the dialog too`);
    assert.ok(!sentences(md).some((s) => /Resume pressed before the server has read/i.test(s) && /no (proof and no )?dialog/i.test(s)), `${file} still says a Resume before the server read the Stop needs no dialog`);
  }
  assert.match(DOCS["README.md"], /\(SECURITY\.md#http-daemon-mode\)/);
  assert.match(DOCS["SECURITY.md"], /A menu bar Stop lives in the server and ends with it\. When the server restarts/);
  const newTab = read("index.js").match(/server\.tool\(\s*"safari_new_tab",\s*"((?:[^"\\]|\\.)*)"/)[1];
  for (const [what, text] of [["safari_new_tab", newTab], ...Object.entries(DOCS)]) {
    const said = [...text.matchAll(/unless `?DAYLIGHT_SHOW_TAB=0`?[^.)]*/gi)].map((m) => m[0]);
    assert.ok(said.length, `${what} no longer says when the new tab is shown`);
    for (const s of said) assert.match(s, /DAYLIGHT_VISUAL=0/, `${what}: ${s}`);
  }
});

test("under launchd the docs, safari_doctor, the helper's own message and postinstall claim nothing unverified: node gets the permissions, and daylight-helper too if a check still fails", () => {
  const texts = { ...DOCS, "safari.js": read("safari.js"), "index.js": read("index.js"), "scripts/postinstall.cjs": read("scripts/postinstall.cjs"),
    "daylight-helper.swift": read("daylight-helper.swift"), "CHANGELOG.md": read("CHANGELOG.md").split("\n# safari-mcp history")[0] };
  for (const [file, raw] of Object.entries(texts)) {
    const text = raw.replace(/\n\s*(\/\/|\*)\s*/g, " "); // a comment's lines joined
    assert.doesNotMatch(text, /checks node itself|node itself when the server runs under launchd|It never checks the helper|which macOS never asks about|node under launchd[^.]{0,40}\b(never|not) (for|to) the helper/i, file);
    assert.match(text, /daylight-helper`?(?: at \$\{[^}]+\})? too\b/, `${file} does not say to grant daylight-helper too when a check still fails under launchd`);
  }
});
