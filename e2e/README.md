# End-to-end tests

These suites drive your real Safari: the overlay's page code, the real server over MCP stdio, the native
keys, the helper, the menu bar item and the Resume dialog. They are separate from the unit tests (`npm test`), which need no browser.

## Requirements

- macOS with Safari, Node.js 20 or newer, `python3` (it serves the test pages) and the repo's dependencies
  (`npm install`). The suites use the `daylight-helper` binary in the repo root (`scripts/build-helper.sh`
  rebuilds it).
- Safari → Settings → Developer → **Allow JavaScript from Apple Events** (turn on Settings → Advanced →
  "Show features for web developers" first if the Developer tab is missing).
- The app that runs the suites (Terminal, your editor) needs Automation access to Safari and System Events.
  The native and outside suites also need the Accessibility grant described in the main README's
  [First run](../README.md#first-run) section (for that app, not for `daylight-helper`).
- The cursor suite needs the Safari window **visible**: it brings Safari to the front for about a minute.
  A hidden tab stops `requestAnimationFrame` and throttles timers, so its tracking and timing checks fail.
  Leave the keyboard and mouse alone while it runs.
- Nothing else may have a tab open on `127.0.0.1:8792` or `127.0.0.1:8793`: the suites find their tab by
  that address.

## Running

```sh
sh e2e/run.sh                                   # all five suites, one after another
sh e2e/run.sh server-test.cjs native-test.cjs   # only these
```

`run.sh` serves `e2e/pages` on `127.0.0.1:8792`, runs the suites, stops the page server and exits non-zero
if any suite failed. To run one suite by hand, serve the pages yourself:

```sh
python3 -m http.server 8792 --bind 127.0.0.1 --directory e2e/pages
node e2e/server-test.cjs
```

Against an installed copy of the package, point `DAYLIGHT_SERVER` at its entry file:

```sh
DAYLIGHT_SERVER=/path/to/node_modules/daylight-mcp/index.js sh e2e/run.sh
```

The suites then spawn that server and import its `visual-cursor.mjs`. The stall suite drives the
`daylight-helper` next to that entry unless `DAYLIGHT_HELPER` (or its first argument) names another binary.
The server itself always uses the helper next to its own `index.js`.

The suites check the server's defaults, so they start it without any `DAYLIGHT_*`, `SAFARI_MCP_*`, `MCP_*`
or `SAFARI_PROFILE` setting from your shell (with `SAFARI_PROFILE` the server would not start). The server
suite then sets `DAYLIGHT_SHOW_TAB=0`, `DAYLIGHT_RISKY_WORDS` and `DAYLIGHT_TEST_RESUME=1`. The last one is
for tests only: it puts the overlay in test mode, which hands the page a `window.__agentUI` handle for the
checks and lets page code release a Stop, weakening the Stop guarantee. Never set it in normal use.

## Safety

Each suite works only in its own Safari window, or in a background tab marked with a `window.name` that
starts with `MCP_`. It never acts on other windows or tabs, closes only its own tabs (or its own window), and
gives the front back to the app that had it. The outside suite's System Events clicks go only to its own
server's menu bar item and dialog (found by process id), and its posted mouse moves and clicks land on the pill's
button in its own window, which it brings to the front first. The extension bridge is off in Daylight, so a test server
never listens on the bridge ports or hands its commands to another running server.

## Suites

### `cursor-test.mjs`: the overlay's page code (44 checks)

No server: it injects the overlay's page code (`cueJS` / `syncJS` from `visual-cursor.mjs`) through
osascript into its own Safari window, which it closes at the end. Every spec it sends carries `test: true`,
the test mode in which the overlay exposes `window.__agentUI` for the checks (outside it the page gets no
handle), and its main overlay is built with `lax: true`, which stands in for the user's real Resume click.

Covers strict CSP with Trusted Types, RTL, hostile global CSS, smooth scroll, a far target, an open shadow
root, a same-origin iframe, the top layer of a modal dialog (Stop stays clickable over it: the overlay moves
into the open dialog and back home when it closes), password masking, the key cue on the focused field,
page-text isolation (the whole document, not only `<body>`), element tracking, Stop / Resume, risky clicks
(Stop clickable while the arrow glides, through the risky wait and while the action runs; it lets a trusted
press at a point under it through, only while that action runs), the small Stop that stays after the agent
goes idle, the Stop button keeping its place (its right edge and top) through a new label, ✗, the small Stop,
Stopped and Resumed on the right-to-left test page, result marks, keycaps, glide timing, icon-font text kept
out of labels, and a checkbox whose label says "Send" not being risky (it can be unticked). Risky words: the built-in words are English action words,
another word is risky only through `riskyWords` (what `DAYLIGHT_RISKY_WORDS` sends) and only as a whole word,
and matching ignores letter case and accents, with a dotted capital I and a dotless i read as i. Resume:
page code (`setStop(0)`, `resumed = 1`, a made-up `proof`) cannot release a held Stop, and page code that
finds the overlay's controller on `document` can neither replace it nor get a proof from it; only the proof
a real (trusted) Resume click leaves releases a Stop. A password field shows only the length of what is
typed.

### `server-test.cjs`: the real server over MCP (58 checks)

Spawns the server and drives a background tab (`DAYLIGHT_SHOW_TAB=0`); it presses Resume through page code,
which only `DAYLIGHT_TEST_RESUME=1` allows, with no macOS dialog (a real Resume click still brings one; the
outside suite checks that).
Also starts a page that answers after 2.5 s on `127.0.0.1:8793`.

- The server: `initialize` names `daylight-mcp`, 98 tools, an optional `why` on 22 of them; `why` shows in
  the pill, and the pill names the agent "Agent" when `DAYLIGHT_AGENT_NAME` is unset; a word from
  `DAYLIGHT_RISKY_WORDS` makes a click risky; once the overlay has acted, the menu bar Stop runs
  (`daylight-helper --stop-button`, so a **■ Stop agent** item shows in the menu bar while the suite runs).
- The bridge is off: `safari_new_tab` answers `receipt: null` with `via: "applescript"` and a note,
  `safari_doctor` says the bridge is off, and the server listens on no TCP port.
- Stop: a stopped page refuses click, evaluate, navigate and switch_tab while snapshot still works, and the
  agent goes on after Resume. Fixed bugs stay fixed: a click right after the page navigated on its own, a click after
  `safari_go_back`, key events carrying `keyCode`, ✗ for "Element not found", icon-only button names,
  dropdown labels.
- Dashboard widgets (`pages/widgets.html`): one click runs a handler once and a form is sent once; invisible
  switch and checkbox inputs and a plain clickable div get the click (never the element in the middle of
  `<main tabindex=-1>`); a React handler higher up does not swallow a label or a submit button; a combobox
  keeps what was typed; the same text in an open menu and behind its backdrop, or in a closed `<select>`,
  clicks what is on screen; the arrow is on the element the tool really clicks; `aria-labelledby` names.
- No OS-level click on its own: a click with no effect is reported (✗), a disabled button is "Not clicked",
  a link to the slow page counts as clicked at once, and `safari_native_click` either lands on our page or
  is refused (macOS 26 makes it an Accessibility press at a screen point, which would hit whatever window is
  on top there).
- Typing and forms (`pages/v11.html`): apostrophes, backslashes and new lines survive fill and fill_form; a
  selector acts on its first visible match; Enter clicks the form's first submit button (its own handler
  runs, no GET with the password), submits nothing in a two-field form without one, and presses a focused
  button (Space too); Tab skips hidden and disabled fields; a checkbox fires change once; type_text with a
  missing target fails instead of typing into the focused field; an empty required field gives "Not
  submitted"; a missing dropdown value shows ✗; passwords, one-time codes, card-like numbers and a national
  ID field are masked; fill_and_submit clicks the filled form's button.
- Stop under pressure: clickable during a risky wait, it lets a click the agent aims with x / y at a point
  under it through to the page (where Stop rests: WebKit does not run the pill's slide-in in a background tab,
  so the check finishes it first, and on failure it shows the tab's real visibility and the pill's transform),
  it survives the page changing right after the press, a page that breaks the
  overlay cannot release it, and it holds the rest of a run_script batch. A stale ref is refused, and among
  twelve "Delete" rows the row clicked is the one the arrow showed.

### `native-test.cjs`: native keys through the real server (7 checks)

Opens its own Safari window (marked `MCP_`) and leaves Safari in the background with your app in front. A
native key and native typing (accented letters, an emoji, a line break in a textarea) reach the focused
field of the agent's tab; with nothing focused and no target, native typing is refused ("No focused element
to type into") instead of sending keys to the page; a JS double click fires `dblclick`; a native click lands
on our page or is refused; with another Safari window in front nothing is typed anywhere (keys posted to
Safari go to its front window).

### `stall-test.cjs`: a page that cannot run scripts (1 check)

Drives the helper directly, as `safari.js` does: the page runs a 6 s long task (for Apple events the same as
an open `alert()` or `confirm()`), and three clicks are sent meanwhile with 2 s, 3 s and 15 s budgets. Only
the one whose caller is still waiting may run, so the page must count 1 click. Uses a background tab of the
front window, marked `MCP_stall_test` and closed at the end. `node e2e/stall-test.cjs [helper]`.

### `outside-test.cjs`: Stop and Resume outside the page (19 checks)

The real server, the real menu bar item and a real macOS dialog. It opens its own Safari window (marked
`MCP_`), brings Safari to the front and leaves it there for the run, 45 to 90 seconds; leave the keyboard and
mouse alone meanwhile. It starts the server with `DAYLIGHT_AGENT_NAME="e2e outside"`, `DAYLIGHT_RISK_MS=4000`
and `DAYLIGHT_TEST_UI=1`, the last only so the checks can find the overlay's button (`window.__agentUI`); Stop
and Resume work as they do for users, not as `DAYLIGHT_TEST_RESUME=1` makes them.

What you see:

- **■ Stop agent · e2e outside** in the menu bar for the whole run. System Events clicks it while a risky click
  waits (about 2 seconds in): that click and the next are held, and the item reads **■ Agent stopped · e2e
  outside**. A second click only opens its menu, whose one entry is **▶ Resume agent · e2e outside**; Esc
  closes it, and the agent stays held. Then the item is clicked again and the entry chosen: the agent goes on
  at once, with no dialog. A click that opens the menu can keep System Events waiting a few seconds.
- The mouse pointer jumps to the pill's **■ Stop** button in the test page and back (where the page sees it
  corrects the aim), then jumps there again, clicks it and jumps back (a real click, posted as a mouse event:
  page code cannot make one), then the same for **▶ Resume**. The pill then
  says, in one line, that a macOS dialog will ask.
- A **Daylight** dialog naming the agent and `127.0.0.1:8792`, for about 2 seconds, until System Events clicks
  **Keep stopped**; the checks read its default button first (Keep stopped). The pill reads Stopped again, the
  next step brings no new dialog, and the menu bar item's **▶ Resume agent**, chosen in its menu, lets the agent
  go on.
- About 5 seconds later (the server shows at most one dialog every 5 s), two more real clicks on the pill's button,
  a second apart: **■ Stop**, then **▶ Resume**, with no tool call between, so the server has not read that Stop.
  The pill names the dialog and no menu bar Resume. The next tool call brings the dialog again, with **Keep
  stopped** as its default; System Events clicks it, and that call is refused: the pill reads Stopped with
  **▶ Resume**, and the menu bar item **■ Agent stopped · e2e outside**. Its **▶ Resume agent** then lets the next
  click run.

The server, its menu bar item and its window go away at the end (the window only while every tab in it carries
an `MCP_` marker), and the app that was in front gets the front back.

## Trying tools by hand

```sh
node e2e/mcp-client.cjs '[["safari_new_tab", {"url": "https://example.com"}], ["safari_snapshot", {}]]'
```

Prints each answer and its time. `["__list", ["safari_click"]]` prints a tool's schema, `["__sleep", 1000]`
waits. `DAYLIGHT_SERVER` works here too.
