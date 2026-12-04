#!/usr/bin/env node
/**
 * Daylight: which clicks the overlay treats as risky (red arrow, a wait in which Stop still works).
 * The built-in words are English; DAYLIGHT_RISKY_WORDS adds more. The driver splits and caps the
 * list, the page escapes the words and matches them, and the words and the page's text go through
 * one normalisation (lowercase, NFKD, combining marks dropped, dotless i as i).
 *
 * The page code runs under jsdom, which has no layout: every element gets a box so it counts as
 * visible.
 *
 * Run:  node --test test/risky-words.test.mjs
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { JSDOM } from "jsdom";

process.env.DAYLIGHT_RISKY_WORDS = " L\u00f6schen | ENVOYER,a.b(c) ,, " + "x".repeat(60);
const { cueJS, RISKY_WORDS, parseRiskyWords } = await import("../visual-cursor.mjs");

test("DAYLIGHT_RISKY_WORDS is split on | and , trimmed, and each word capped at 40 characters", () => {
  assert.deepEqual(RISKY_WORDS, ["L\u00f6schen", "ENVOYER", "a.b(c)", "x".repeat(40)]);
});

test("at most 50 extra words are kept, and none when the setting is unset", () => {
  const many = parseRiskyWords(Array.from({ length: 60 }, (_, i) => `w${i}`).join("|"));
  assert.equal(many.length, 50);
  assert.equal(many[49], "w49");
  assert.deepEqual(parseRiskyWords(undefined), []);
});

function page(html) {
  const { window } = new JSDOM(`<body>${html}</body>`, {
    url: "https://example.test/", pretendToBeVisual: true, runScripts: "outside-only",
  });
  window.Element.prototype.getBoundingClientRect = () => ({ left: 10, top: 10, right: 110, bottom: 50, width: 100, height: 40, x: 10, y: 10 });
  window.Element.prototype.getClientRects = function () { return [this.getBoundingClientRect()]; };
  Object.defineProperty(window.HTMLElement.prototype, "innerText", { get() { return this.textContent; } });
  return window;
}

test("a click is risky by a built-in word or an extra one, in any letter case and with or without marks", () => {
  const window = page(`
    <button id="extra">l\u00d6SCHEN</button>
    <button id="extra2">Envoyer le message</button>
    <button id="builtin">Send now</button>
    <button id="dotted">SUBM\u0130T</button>
    <button id="dotless">subm\u0131t</button>
    <button id="literal">a.b(c)</button>
    <button id="pattern">axbc</button>
    <button id="safe">Cancel</button>
    <label><input type="checkbox" id="box"> Send me a weekly summary</label>`);
  const risky = (selector) => {
    const out = window.eval(cueJS({ kind: "click", selector, key: "k", riskyWords: RISKY_WORDS }));
    return JSON.parse(out).risky;
  };
  try {
    assert.equal(risky("#extra"), 1, "an extra word matches whatever its case and marks");
    assert.equal(risky("#extra2"), 1, "an extra word matches as a whole word inside a longer name");
    assert.equal(risky("#builtin"), 1, "built-in English word");
    assert.equal(risky("#dotted"), 1, "a dotted capital I reads as i");
    assert.equal(risky("#dotless"), 1, "a dotless i reads as i");
    assert.equal(risky("#literal"), 1, "an extra word with regex characters matches literally");
    assert.equal(risky("#pattern"), 0, "... and not as a pattern");
    assert.equal(risky("#safe"), 0, "no risky word");
    assert.equal(risky("#box"), 0, "a checkbox can be changed back, whatever its label says");
  } finally {
    window.close();
  }
});
