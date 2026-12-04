#!/usr/bin/env node
/**
 * How a tool argument reaches the page: escaped into a single-quoted JS literal, flattened by runJS
 * onto one line of an AppleScript `do JavaScript "…"`, and sent with the stale guard armed. Two ways a
 * value stopped being data on that trip:
 *
 *  - runJS's comment stripper (/^\s*\/\/[^\n]*$/gm) took U+2028 / U+2029 for the start of a line, so
 *    "x" U+2028 "//" cut the rest of that line away, closing quote and all. safari_verify_state escaped
 *    `expected` only for backslash, quote and newlines, so its argument then ran as page code; it is a
 *    read tool, which the overlay's Stop never holds.
 *  - arming the stale guard replaced its sentinel digits (9000000000000001) anywhere in the script, in a
 *    value typed into a field too.
 *
 * The page scripts are built by safari.js's own functions and flattened by its own chain.
 *
 * Run:  node --test test/page-script-escaping.test.mjs
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import { JSDOM } from "jsdom";
import { escJsSingleQuote } from "../injected-escape.js";
import { PAGE_FIELD_JS } from "../sensitive-fields.js";

const SAFARI = readFileSync(new URL("../safari.js", import.meta.url), "utf8");
function fnSource(name) {
  const at = SAFARI.search(new RegExp(`\\n(?:export )?(?:async )?function ${name}\\(`));
  assert.ok(at >= 0, `safari.js declares ${name}`);
  return SAFARI.slice(at + 1, SAFARI.indexOf("\n}\n", at) + 2).replace(/^export /, "");
}
const compile = (source, names, deps = {}) =>
  new Function(...Object.keys(deps), `${source}\nreturn { ${names.join(", ")} };`)(...Object.values(deps));

// runJS's chain as _doJSLiteral spells it (the other copies must match it), and the stale guard.
const { _doJSLiteral, _staleGuardJS, _armStale } = compile(
  SAFARI.slice(SAFARI.indexOf("function _doJSLiteral("), SAFARI.indexOf("\nfunction _tabUnprovenError(")),
  ["_doJSLiteral", "_staleGuardJS", "_armStale"]
);
// The script the page runs: AppleScript undoes the \\ and \" escaping of its string literal.
const asPage = (js) => _doJSLiteral(js).replace(/\\(["\\])/g, "$1");

test("every copy of runJS's comment stripper starts a line only at a real newline", () => {
  const OLD = "/^\\s*\\/\\/[^\\n]*$/gm";
  const NEW = ".replace(/(^|\\n)[ \\t]*\\/\\/[^\\n]*/g, '$1')";
  assert.equal(SAFARI.split(OLD).length - 1, 0, "a copy still takes U+2028 / U+2029 for a line start");
  assert.equal(SAFARI.split(NEW).length - 1, 4, "_doJSLiteral, runJS, runJSLarge and the helpers each strip comments the same way");

  // A value JSON.stringify leaves raw (the overlay's cue does) survives the trip, comment lines still go.
  const value = "a\u2028// b\u2029//c";
  const js = `(function(){\n  // a comment line\n  var v = ${JSON.stringify(value)};\n\t// another\n  return v;\n})()`;
  assert.equal(vm.runInNewContext(asPage(js)), value);
});

// The e2e overlay suite injects page code through osascript itself, so it carries its own copy of the chain.
test("e2e/cursor-test.mjs flattens page code the way runJS does", () => {
  const e2e = readFileSync(new URL("../e2e/cursor-test.mjs", import.meta.url), "utf8");
  const chain = /const flat = \(c\) => (c[^;\n]+);/.exec(e2e)?.[1];
  assert.ok(chain, "e2e/cursor-test.mjs defines flat()");
  assert.ok(chain.includes(".replace(/(^|\\n)[ \\t]*\\/\\/[^\\n]*/g, '$1')"), chain);
  const flat = new Function("c", `return ${chain};`);
  const value = "a\u2028// b\u2029//c";
  assert.equal(vm.runInNewContext(flat(`(function(){\n  // a comment line\n  var v = ${JSON.stringify(value)};\n  return v;\n})()`)), value);
});

// ---------- the read tools' page scripts ----------

// The first one broke safari_verify_state out of its string and clicked the page's button.
const PAYLOADS = [
  '+(function(){document.getElementById("del").click();return 1})()});\u2028//',
  "x\u2028//';window.__pwned=1;//",
  "x\u2029// \\';window.__pwned=1;\"//",
];
const page = () => new JSDOM(
  `<!doctype html><body><input id="f" value="old"><button id="del" onclick="window.__deleted=1">Delete account</button></body>`,
  { url: "https://bank.example/", runScripts: "outside-only" }
).window;

// Each read tool with the arguments it puts into the page (the payload in every string one).
const READ_TOOLS = [
  { name: "verifyState", argsOf: (p) => ({ selector: p, expected: p }) },
  { name: "verifyState", argsOf: (p) => ({ selector: "#f", expected: p }) },
  { name: "readPage", argsOf: (p) => ({ selector: p }) },
  { name: "getElementInfo", argsOf: (p) => ({ selector: p }) },
  { name: "querySelectorAll", argsOf: (p) => ({ selector: p }) },
  { name: "takeSnapshot", argsOf: (p) => ({ selector: p, _gen: 0 }) },
  { name: "getAccessibilityTree", argsOf: (p) => ({ selector: p }) },
  { name: "extractTables", argsOf: (p) => ({ selector: p }) },
  { name: "extractLinks", argsOf: (p) => ({ filter: p }) },
  { name: "getNetworkDetails", argsOf: (p) => ({ filter: p }) },
  { name: "getComputedStyles", argsOf: (p) => ({ selector: p, properties: [p, "color"] }) },
  { name: "getConsoleByLevel", argsOf: (p) => ({ level: p }) },
  { name: "getLocalStorage", argsOf: (p) => ({ key: p }) },
  { name: "getSessionStorage", argsOf: (p) => ({ key: p }) },
  { name: "getIndexedDB", argsOf: (p) => ({ dbName: p, storeName: p }) },
  { name: "waitFor", argsOf: (p) => ({ selector: p, text: p, timeout: 1 }) },
  { name: "reactSelectListOptions", argsOf: (p) => ({ selector: p }) },
  { name: "reactSelectListOptions", argsOf: (p) => ({ ref: p }) },
];

for (const { name, argsOf } of READ_TOOLS) {
  test(`${name}(${Object.keys(argsOf("")).join(", ")}) carries U+2028 / U+2029 + "//" in its arguments as data`, async () => {
    for (const payload of PAYLOADS) {
      const window = page();
      const scripts = [], broken = [];
      const runJS = async (js) => {
        scripts.push(js);
        const flat = asPage(js);
        try { new vm.Script(flat); } catch (e) { broken.push(`${e.name}: ${e.message}`); return ""; }
        try {
          const result = window.eval(flat);
          result?.then?.(null, () => {}); // an async read (IndexedDB) has nothing to read here
          return String(result ?? "");
        } catch { return ""; }
      };
      const { [name]: build } = compile(fnSource(name), [name], {
        runJS, pageJS: runJS, _evaluateAsync: runJS, escJsSingleQuote, PAGE_FIELD_JS, refSelector: (ref) => `[data-mcp-ref="${ref}"]`,
        ensureHelpers: async () => {}, setTimeout: (fn) => setImmediate(fn),
      });
      const args = argsOf(payload);
      const out = await build(args).catch((e) => e.message);
      assert.ok(scripts.length > 0, `${name} sent no page script`);
      assert.deepEqual(broken, [], `${name}'s page script no longer parses`);
      assert.equal(window.__deleted, undefined, `${name}'s argument clicked the page's button`);
      assert.equal(window.__pwned, undefined, `${name}'s argument ran as page code`);
      assert.ok(scripts.some((js) => js.includes(`'${escJsSingleQuote(payload)}'`) || js.includes(`'${escJsSingleQuote(`[data-mcp-ref="${payload}"]`)}'`)),
        `${name} did not put the argument into a single-quoted literal through escJsSingleQuote`);
      if (name === "verifyState" && args.selector === "#f") assert.equal(JSON.parse(out).expected, payload, "verify_state's expected did not come back as given");
    }
  });
}

// ---------- the stale guard ----------

const DIGITS = "9000000000000001";

test("arming the stale guard leaves a value with the sentinel's digits alone", async () => {
  // safari_fill's page script for a value that carries the digits, sent the way runJS sends it.
  const value = `IBAN ${DIGITS} / ${DIGITS}`;
  const scripts = [];
  const { fill } = compile(fnSource("fill"), ["fill"], {
    runJS: async (js) => { scripts.push(js); throw new Error("captured"); },
    escJsSingleQuote, PAGE_FIELD_JS, refSelector: (ref) => ref,
  });
  await assert.rejects(fill({ selector: "#iban", value }), /captured/);
  const script = `tell application "Safari" to do JavaScript "${_staleGuardJS()}${_doJSLiteral(scripts[0])}" in tab 2 of window id 7`;
  const valueCount = script.split(DIGITS).length - 1 - 2; // the guard carries the sentinel twice
  assert.ok(valueCount >= 2, "the fill script does not carry the value");

  const before = Date.now();
  const armed = _armStale(script, 15000);
  const deadlines = [...armed.matchAll(/Date\.now\(\)>(\d+)&&!\(performance\.timeOrigin\+performance\.now\(\)<=(\d+)\)/g)];
  assert.equal(deadlines.length, 1, "the guard is not there exactly once");
  for (const d of deadlines[0].slice(1)) assert.ok(Number(d) >= before + 15000 && Number(d) <= Date.now() + 15000, "the guard is not armed with the call's deadline");
  assert.equal(armed.split(DIGITS).length - 1, valueCount, "arming changed the typed value");
  assert.equal(armed, script.replace(_staleGuardJS(), _staleGuardJS().split(DIGITS).join(deadlines[0][1])), "arming changed more than the guard");
});

test("arming the stale guard leaves even a value that spells the guard out alone", () => {
  // A value JSON.stringify puts into a double-quoted literal keeps its single quotes: the guard's whole text.
  const value = _staleGuardJS();
  const script = `tell application "Safari" to do JavaScript "${_staleGuardJS()}${_doJSLiteral(`(function(){return ${JSON.stringify(value)}})()`)}" in tab 2 of window id 7`;
  const armed = _armStale(script, 5000);
  assert.notEqual(armed, script, "the guard was not armed");
  assert.ok(armed.includes(`return \\"${value}\\"`), "the value was armed as if it were the guard");
  assert.equal(armed.split(DIGITS).length - 1, 2, "the value lost its digits");
});
