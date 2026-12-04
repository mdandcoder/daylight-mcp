#!/usr/bin/env node
/**
 * Pairing hands a downloaded Safari extension the bridge token without building it in.
 * `safari-mcp pair` prints a one-time code; the extension's popup trades it at POST /pair.
 * Covered here: the code itself, the worker's token and pairing code, and the popup.
 * (Daylight keeps the extension bridge off and has no `pair` command, so the round trip
 * through the CLI and a live bridge, and the Xcode app's token build script, are gone.)
 *
 * Run:  node --test test/pairing.test.mjs
 */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, statSync, existsSync, writeFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import { createPairingCode, consumePairingCode, normalizePairingCode, PAIRING_TTL_MS } from "../pairing.js";

const tempFile = () => join(mkdtempSync(join(tmpdir(), "safari-mcp-pairing-")), "pairing");

test("a pairing code is 8 Crockford base32 characters, stored only as a private hash", () => {
  const file = tempFile();
  const code = createPairingCode({ file });
  assert.match(code, /^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
  assert.equal(statSync(file).mode & 0o777, 0o600);
  const stored = readFileSync(file, "utf8");
  assert.ok(!stored.includes(code.replace("-", "")), "the file must not hold the code itself");
  assert.match(JSON.parse(stored).sha256, /^[0-9a-f]{64}$/);
});

test("a code works once, however it is typed", () => {
  const file = tempFile();
  const code = createPairingCode({ file });
  const typed = ` ${code.toLowerCase().replace("-", " ")} `;
  assert.equal(normalizePairingCode(typed), code.replace("-", ""));
  assert.equal(consumePairingCode(typed, { file }), "ok");
  assert.equal(existsSync(file), false);
  assert.equal(consumePairingCode(code, { file }), "missing");
});

test("a bridge that cannot remove the code file hands out no token", { skip: process.getuid?.() === 0 && "root can remove it anyway" }, () => {
  // Bridges on several ports share the file. When two match the same code at once, the one
  // that finds it already gone must not pair too. A read-only folder fails the removal the same way.
  const file = tempFile();
  const code = createPairingCode({ file });
  chmodSync(dirname(file), 0o500);
  try {
    assert.equal(consumePairingCode(code, { file }), "missing");
  } finally {
    chmodSync(dirname(file), 0o700);
  }
});

test("letters that look like digits read as those digits", () => {
  assert.equal(normalizePairingCode("o1il-OOLI"), "0111" + "0011");
});

test("an expired code is refused and removed", () => {
  const file = tempFile();
  const now = Date.now();
  const code = createPairingCode({ file, now });
  assert.equal(consumePairingCode(code, { file, now: now + PAIRING_TTL_MS }), "expired");
  assert.equal(existsSync(file), false);
});

test("five wrong guesses burn the code", () => {
  const file = tempFile();
  const code = createPairingCode({ file });
  const wrong = code.startsWith("0") ? "1111-1111" : "0000-0000";
  for (let i = 0; i < 4; i++) assert.equal(consumePairingCode(wrong, { file }), "invalid");
  assert.equal(existsSync(file), true);
  assert.equal(consumePairingCode("", { file }), "invalid");
  assert.equal(existsSync(file), false);
  assert.equal(consumePairingCode(code, { file }), "missing");
});

test("a damaged pairing file never pairs", () => {
  const file = tempFile();
  for (const content of ["", "{", "null", JSON.stringify({ expiresAt: Date.now() + 60000 })]) {
    writeFileSync(file, content);
    assert.notEqual(consumePairingCode("0000-0000", { file }), "ok");
  }
});

const worker = readFileSync(new URL("../extension/background.js", import.meta.url), "utf8");
const popupHtml = readFileSync(new URL("../extension/popup/popup.html", import.meta.url), "utf8");
const popupJs = readFileSync(new URL("../extension/popup/popup.js", import.meta.url), "utf8");

const TOKEN = "c".repeat(64);
const BUILT_IN = "d".repeat(64);

/** The worker's token and pairing functions, run against fakes. */
function pairingHarness({ fetch, store = {}, ports = [9224, 9228] }) {
  const block = worker.slice(
    worker.indexOf("const _PAIRED_BRIDGE_TOKEN_KEY"),
    worker.indexOf("async function _bridgeFetch(")
  );
  const calls = { connect: 0, badges: [], wake: 0 };
  const browser = {
    storage: { local: {
      get: async (key) => (key in store ? { [key]: store[key] } : {}),
      set: async (values) => { Object.assign(store, values); },
    } },
    runtime: { getURL: (path) => `safari-web-extension://test/${path}` },
    action: { setBadgeText: ({ text }) => calls.badges.push(text), setBadgeBackgroundColor: () => {} },
  };
  const api = Function(
    "BRIDGE_PORTS", "browser", "fetch", "connect", "updateBadge", "_publishContentWakeToken",
    `let _bridgeAuthTokenPromise = null; let isConnected = false; let _reconnectTimer = null; let _reconnectDelay = 60000;
     ${block}
     return { _bridgeAuthToken, _pairWithBridge, _showPairingNeeded, problem: () => _bridgeAuthProblem };`
  )(
    ports, browser, fetch,
    () => { calls.connect++; },
    (text) => calls.badges.push(text),
    async () => { calls.wake++; }
  );
  return { ...api, store, calls };
}

const builtInFetch = (body, ok = true) => async (url) => {
  assert.equal(url, "safari-web-extension://test/bridge-auth-token");
  if (!ok) throw new TypeError("resource missing");
  return new Response(body);
};

test("a paired token wins over a built-in one", async () => {
  const h = pairingHarness({ fetch: builtInFetch(BUILT_IN), store: { mcpPairedBridgeTokenV1: TOKEN } });
  assert.equal(await h._bridgeAuthToken(), TOKEN);
});

test("a locally built app still uses its built-in token", async () => {
  assert.equal(await pairingHarness({ fetch: builtInFetch(BUILT_IN) })._bridgeAuthToken(), BUILT_IN);
  const garbage = pairingHarness({ fetch: builtInFetch(BUILT_IN), store: { mcpPairedBridgeTokenV1: "not-a-token" } });
  assert.equal(await garbage._bridgeAuthToken(), BUILT_IN, "a malformed stored value is ignored");
});

test("a downloaded app before pairing has no token, and asks again next time", async () => {
  const h = pairingHarness({ fetch: builtInFetch("", false) });
  await assert.rejects(h._bridgeAuthToken());
  h.store.mcpPairedBridgeTokenV1 = TOKEN;
  assert.equal(await h._bridgeAuthToken(), TOKEN, "a failed read is not cached");
});

test("pairing stores the token the bridge returns and reconnects", async () => {
  const requests = [];
  const h = pairingHarness({
    store: { mcpBridgeUrl: "http://127.0.0.1:9228" },
    fetch: async (url, init) => {
      requests.push({ url, init });
      if (url.startsWith("http://127.0.0.1:9228")) throw new TypeError("connection refused");
      return Response.json({ token: TOKEN });
    },
  });
  assert.deepEqual(await h._pairWithBridge("k7qf-3mzd"), { ok: true });
  assert.deepEqual(requests.map((r) => r.url), ["http://127.0.0.1:9228/pair", "http://127.0.0.1:9224/pair"]);
  assert.equal(requests[1].init.method, "POST");
  assert.deepEqual(JSON.parse(requests[1].init.body), { code: "k7qf-3mzd" });
  assert.ok(!requests.some((r) => r.url.includes("k7qf")), "the code never goes in a URL");
  assert.equal(h.store.mcpPairedBridgeTokenV1, TOKEN);
  assert.equal(await h._bridgeAuthToken(), TOKEN);
  assert.equal(h.calls.connect, 1);
  assert.equal(h.calls.wake, 1, "the derived wake token is republished from the new token");
});

test("a refused code is reported and stores nothing", async () => {
  const error = "That pairing code is not valid.";
  const h = pairingHarness({ fetch: async () => Response.json({ error }, { status: 401 }) });
  assert.deepEqual(await h._pairWithBridge("0000-0000"), { ok: false, error });
  assert.equal(h.store.mcpPairedBridgeTokenV1, undefined);
  assert.equal(h.calls.connect, 0);
});

test("a bridge without /pair is named as too old; no bridge at all is named too", async () => {
  const old = pairingHarness({ fetch: async () => new Response("Not found", { status: 404 }) });
  assert.match((await old._pairWithBridge("0000-0000")).error, /too old to pair/);
  // An old daemon on one port must not hide a newer one on the next.
  const mixed = pairingHarness({
    fetch: async (url) => (url.includes(":9224/") ? new Response("Not found", { status: 404 }) : Response.json({ token: TOKEN })),
  });
  assert.deepEqual(await mixed._pairWithBridge("0000-0000"), { ok: true });
  assert.equal(mixed.store.mcpPairedBridgeTokenV1, TOKEN);
  const none = pairingHarness({ fetch: async () => { throw new TypeError("refused"); } });
  assert.match((await none._pairWithBridge("0000-0000")).error, /No Safari MCP server is running/);
});

test("a malformed token in a 200 reply is never stored", async () => {
  const h = pairingHarness({ fetch: async () => Response.json({ token: "short" }) });
  assert.equal((await h._pairWithBridge("0000-0000")).ok, false);
  assert.equal(h.store.mcpPairedBridgeTokenV1, undefined);
});

test("pairing is offered with a badge, and the popup can read why", async () => {
  const h = pairingHarness({ fetch: builtInFetch("", false) });
  h._showPairingNeeded("rejected");
  assert.equal(h.problem(), "rejected");
  assert.equal(h.store.mcpStatus, "rejected");
  assert.deepEqual(h.calls.badges, ["PAIR"]);
});

// connect()'s unpaired and rejected paths run in test/reconnect-drops-command.test.mjs.
test("a connected worker clears the pairing problem, and only the popup may pair", () => {
  assert.match(worker, /isConnected = true;\s*_bridgeAuthProblem = "";/);
  assert.match(worker, /if \(msg\.action === "pairBridge"\) \{\s*if \(sender\?\.tab\) return false;/);
  assert.match(worker, /auth: _bridgeAuthProblem/);
});

function openPopup({ status, pair = async () => ({ ok: true }) }) {
  const dom = new JSDOM(popupHtml.replace('<script src="popup.js"></script>', ""), { runScripts: "outside-only" });
  const sent = [];
  dom.window.browser = {
    storage: { local: { get: async () => ({}), set: async () => {} } },
    runtime: {
      sendMessage: async (message) => {
        sent.push(message);
        if (message.action === "getStatus") return status;
        if (message.action === "pairBridge") return pair(message.code);
      },
    },
  };
  dom.window.eval(popupJs);
  const $ = (id) => dom.window.document.getElementById(id);
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
  return { dom, sent, $, settle };
}

test("the popup asks for a code only when the extension is unpaired or rejected", async () => {
  for (const [status, text, form] of [
    [{ connected: false, enabled: true, auth: "unpaired" }, "Not paired", true],
    [{ connected: false, enabled: true, auth: "rejected" }, "Pairing needed", true],
    [{ connected: true, enabled: true, auth: "" }, "Connected", false],
    [{ connected: false, enabled: false, auth: "" }, "Paused", false],
  ]) {
    const popup = openPopup({ status });
    await popup.settle();
    assert.equal(popup.$("statusText").textContent, text);
    assert.equal(popup.$("pairForm").hidden, !form, `form for ${text}`);
  }
});

test("the popup formats the code, pairs through the worker, and shows its answer", async () => {
  let answer = { ok: false, error: "That pairing code has expired." };
  const popup = openPopup({ status: { connected: false, enabled: true, auth: "unpaired" }, pair: async () => answer });
  await popup.settle();
  const input = popup.$("pairCode");
  input.value = " k7qf 3mzd ";
  input.dispatchEvent(new popup.dom.window.Event("input"));
  assert.equal(input.value, "K7QF-3MZD");

  popup.$("pairForm").dispatchEvent(new popup.dom.window.Event("submit", { cancelable: true }));
  await popup.settle();
  assert.deepEqual({ ...popup.sent.at(-1) }, { action: "pairBridge", code: "K7QF-3MZD" });
  assert.equal(popup.$("pairMessage").textContent, "That pairing code has expired.");
  assert.equal(popup.$("pairMessage").className, "pair-message error");

  answer = { ok: true };
  popup.$("pairForm").dispatchEvent(new popup.dom.window.Event("submit", { cancelable: true }));
  await popup.settle();
  assert.match(popup.$("pairMessage").textContent, /^Paired/);
  assert.equal(input.value, "");
  assert.equal(popup.$("pairButton").disabled, false);
});
