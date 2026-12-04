# Security Policy

## Reporting a vulnerability

Please report security problems privately, through GitHub's private vulnerability reporting on Daylight's repository: open the repository's **Security and quality** tab (called **Security** on older GitHub pages; when the tab is not shown, it is in the **⋯** menu) and click **Report a vulnerability**. Only the maintainers can read the report.

Please do not open a public issue for a vulnerability. Say what you found, how to reproduce it and what an attacker could do with it. We will confirm that we received it, work with you on a fix, and agree with you on when to disclose it.

## Supported versions

Daylight is at 0.x. Security fixes go into the latest release only.

| Version | Security fixes |
|---|---|
| Latest 0.x release (0.1.x today) | Yes |
| Older 0.x releases | No |

## Scope

### In scope

- The `daylight-mcp` package: the MCP server (`index.js`, `safari.js`, `mcp-helpers.js`, `transport.js` and the modules they load), the overlay and its Stop / Resume hold (`visual-cursor.mjs`), the native helper (`daylight-helper.swift` and the shipped `daylight-helper` binary) and `scripts/postinstall.cjs`. This includes the code Daylight took over from safari-mcp unchanged: report it here too.

### Out of scope

- Safari and macOS. Report those to [Apple](https://support.apple.com/en-us/102549).
- MCP clients and the MCP specification.
- The Safari extension in `extension/`. Daylight keeps it, unchanged, only because upstream's unit tests read it; Daylight neither ships nor uses it.
- The ways a page's own scripts can interfere with the overlay that [What a hostile page can still do](#what-a-hostile-page-can-still-do) lists, and the limits that [What Stop does not guarantee](#what-stop-does-not-guarantee) lists. Any other way around Stop or Resume is in scope.

## Security model

### How Daylight drives Safari

- Daylight runs JavaScript in the agent's Safari tab through AppleScript's `do JavaScript`. It sends those scripts, native keys and accessibility clicks through `daylight-helper`, a long-running Swift process it starts.
- With `DAYLIGHT_NO_HELPER=1`, every script runs through a plain `osascript` process instead, and the native tools (keys, accessibility clicks, typing) are unavailable.
- This needs Safari's **Allow JavaScript from Apple Events**. It also needs macOS Automation permission (Accessibility too, for native input) for the app your MCP client runs in, or for node when the server runs under launchd (see [The native helper](#the-native-helper)).
- **The Safari extension bridge is off** (`_BRIDGE_OFF` in `index.js`). Nothing listens on its ports (9224 and 9223), so its pairing endpoint never answers. No bridge or proxy token file is created or read, and the server never proxies through another server. A tool call that passes a tab receipt is refused.
- **It drives your real Safari.** Pages see your cookies and logins, and the agent can do anything you can do on the sites you are signed into.
- **Tab ownership.** By default a session acts only on tabs it opened itself. `SAFARI_MCP_ALLOW_USER_TABS=1` lets an explicit `safari_switch_tab` adopt one of yours.
- `safari_new_tab` makes the session's new tab the current tab of its window (unless `DAYLIGHT_SHOW_TAB=0` or `DAYLIGHT_VISUAL=0`), without activating Safari. It finds that tab and its window by the session's marker: never by a bare index, and never by taking the front window.

### Transports and network

- By default the server talks to its MCP client over stdio and listens on no port.
- The HTTP daemon is opt-in (`SAFARI_MCP_HTTP=1`). It listens on 127.0.0.1 only, on port 9225 or `SAFARI_MCP_HTTP_PORT`. It refuses a request whose Host, or Origin when there is one, does not name loopback on that port, so that web pages cannot reach it through DNS rebinding.
- **The HTTP daemon has no authentication.** Any program on the Mac that can reach the port can use every tool.
- **No telemetry and no update checks.** Daylight opens no network connections except on loopback. `postinstall` only re-signs the helper and prints a message.

### Private data

- Read tools never return the value of a password, one-time-code or payment-card field. They report `[redacted N chars]`.
- The overlay gets typed text only as a preview, and only once the page has shown that the target is an ordinary field. The preview is the text cut to 28 characters, which that field receives anyway when it is typed.
- For these, the overlay gets only the length of the text:
  - A secret-looking field: a password field, or one whose selector, name, id, `aria-label`, placeholder or autocomplete value holds a secret word anywhere, ignoring case and accents. The built-in words are English and cover passwords, one-time codes, PINs, tokens, cards, account and ID numbers, passports and the like. `DAYLIGHT_SECRET_WORDS` adds more, each trimmed.
  - A card-, account- or ID-like number, or an IBAN.
  - A frame.
  - Typing with no target.
- The agent's `why` is shown in the page's status pill, cut to 80 characters, and page scripts can read it. The tool description tells agents never to put passwords, codes, card numbers or other private data in it.

### Stop and Resume

Stop is an emergency brake for an agent's mistakes, and the overlay is a visibility aid. Neither is a sandbox. The overlay and its Stop button run inside the page, in the same JavaScript world as the page's own scripts. Two parts run outside the page, where no page script reaches: the menu bar item, with its Stop and its Resume, and the macOS dialog that confirms every Resume pressed on the page.

#### How you stop the agent

- Press **■ Stop** in the status pill, press Esc in the page, or click **■ Stop agent** in the menu bar.
- Esc works whenever the overlay is on the page, except while the agent's own native key press runs.
- The Stop button takes clicks while an action runs too. The exception is a click or hover of the agent's own that aims at a point under the button: that one goes through to the page. The point is checked against where the button rests, so it goes through while the pill still slides in, too.
- The Stop button keeps its place, whatever the pill says, so a click aimed at it never lands on the page below its old place. On a narrow page, or with large text (Safari's minimum font size), a long agent name is cut to keep it there. After about 25 idle seconds, the frame and the rest of the pill go, and a small Stop button stays at the top of the page.
- A double click on **■ Stop** stops. Its second click lands on **▶ Resume** and is ignored: only a click of its own resumes, so a double click on **▶ Resume** leaves the agent stopped.
- A held tool call returns "STOPPED BY USER". The answer tells the agent not to act, to ask you what you want, and how you can let it go on.

#### What Stop guarantees

- Before every tool call that acts on a page (every tool except the ones that only read), the server asks the overlay in the agent's current tab whether you pressed Stop. It asks again after the arrow's glide and the risky-click wait, right before the action.
- `safari_run_script` asks before every step that is not a read, with its own session's check.
- `safari_new_tab`, `safari_switch_tab`, `safari_close_tab` and `safari_wait_for_new_tab` ask before they change tabs, as do `safari_run_script`'s `newTab`, `switchTab` and `closeTab` steps. In the same step the overlay leaves the tab they move away from, so no Stop button stays in a tab the server no longer reads. When the move does not happen, the overlay comes back to the tab the agent is still on.
- Once the server has read a Stop, it refuses every later page action of that session, on any page and in any tab, until you resume. Reads still run.
- A Stop pressed while an action runs is read right after it. One pressed just before the page reloads, or moves to another page of the same origin, is kept in that tab's session storage. So is a Stop you resumed there before the server read it: the new page shows it as Stopped, and a Resume there brings the dialog.
- A cue the page could not run (an error in the page) or answered with something that is not an answer (a broken overlay) is followed by a bare Stop check that carries no agent text. A page that does not answer in time is not asked again; while the server holds a Stop, the action is still refused.

#### Which tools Stop holds

- **With the arrow and an optional `why`:** `safari_click`, `safari_click_and_read`, `safari_click_and_wait`, `safari_double_click`, `safari_right_click`, `safari_native_click`, `safari_hover`, `safari_native_hover`, `safari_fill`, `safari_native_type`, `safari_replace_editor`, `safari_clear_field`, `safari_select_option`, `safari_react_select_set`, `safari_type_text`, `safari_press_key`, `safari_native_keyboard`, `safari_scroll_to_element`, `safari_upload_file` and `safari_drag`. `safari_fill_form` and `safari_fill_and_submit` take `why` too and show the arrow on each field, then on the submit button. Without `why`, the pill shows the step alone.
- **Named in the pill afterwards:** `safari_navigate`, `safari_navigate_and_read`, `safari_go_back`, `safari_go_forward` and `safari_reload`.
- **With a line in the pill:** `safari_evaluate`, `safari_eval_file`, `safari_paste_image` and `safari_handle_dialog`.
- **With no arrow:** `safari_new_tab`, `safari_switch_tab`, `safari_close_tab`, `safari_wait_for_new_tab`, `safari_run_script` (its click, hover, typing, key, scroll-to-element, upload and JavaScript steps show their arrow or pill line as their tools do), scrolling, cookie and storage writes, clipboard writes, network mocks and throttling, emulation, window resizing and geolocation.
- **Never held:** tools that only read (snapshots, page text, screenshots, tab lists, waits, getters, `safari_doctor`). Screenshots and PDF export hide the overlay while they capture.

#### The menu bar item

- The menu bar item is `daylight-helper --stop-button`, a process of its own. The server starts it when the overlay first acts, starts it again at the next page action if it went away, and ends it with the server.
- While the agent runs, the item reads **■ Stop agent**. A click on it holds every session of the server.
- The server reads the item before every page action and after every action, whatever page or tab the agent is on. So a Stop there is not lost when a page opens another site, and it works in a tab you cannot see.
- While every session is held, the item reads **■ Agent stopped** and carries a menu with one entry, **▶ Resume agent**. Choosing it lets every session go on at its next call, without a dialog, since no page reaches the menu bar.
- That Resume also lets go an agent that has no tab left to show a Resume button in. A page's Stop that the server has read goes with it, also once the page has moved to another page of its site, and so does a Resume pressed on the page of such a Stop, which then needs no dialog. A Resume dialog that is still open closes.
- A Stop pressed on the page after you chose Resume still holds, and so does one the page reports in the same check. A Resume pressed on the page of a Stop the server has not read still brings the dialog.
- The item cannot tell whether its Stop came before or after a Resume pressed on the page. So once the server reads a click on its Stop, it drops every Resume pressed on the page that you have not confirmed yet: the next step is refused with no dialog, and a dialog that is already open keeps the Stop, whatever you answer. A Resume in its menu that the server reads after that Stop ends this: a Resume pressed on the page may have come after both, so it brings the dialog.
- A click on the item while it reads stopped only opens its menu. So a double click on Stop, a click aimed at Stop that lands just as the label turns, or a second click made to be safe never resumes.
- The item ends with the agent's name (`DAYLIGHT_AGENT_NAME`), so the items of several servers can be told apart.

#### Resume on the page

- A Resume on the page takes two things. First, the page answers with a valid one-time proof: a hash of a fresh random nonce and the session's random key, which the overlay's Resume button leaves on a click. Then you choose Resume in a macOS dialog, which the server shows through an `osascript` process of its own.
- The dialog comes when the agent next acts, not when you press Resume.
- A Resume pressed before the server has read your Stop needs the proof and the dialog too. That covers a second click made to be sure, Esc and then a click, and a click a page fakes. The server finds that Resume at the agent's next step and holds the agent from then on, as if it had read your Stop. It asks in that same step, and your answer decides the step: "Resume" runs it (except in one rare race, below), and anything else refuses it and keeps the Stop.
- From the moment the page hands out a proof until you answer, it answers every Stop check as stopped, also on the next page of the same site. So a parallel call of the agent is refused, whatever order the answers come back in. Your answer ends that wait, and so does the menu bar's Resume, also for a page of that site that the tab comes back to after it left the site while the dialog asked.
- One rare race loses your "Resume". The answer that carries the proof comes back late, a parallel call's answer holds the agent first, and a third call checks Stop before the late answer arrives: that check turns the wait into a Stop. The dialog still asks, but "Resume" then refuses the step too, the page shows Stopped, and you resume again.
- "Keep stopped" is the dialog's default and cancel button. No answer within 45 seconds, or a dialog that cannot be shown, keeps the Stop too.
- The dialog names the agent (`DAYLIGHT_AGENT_NAME`) and the host of its tab as Safari reports it, not as the page says. Both reach `osascript` as arguments.
- A session checks a held Stop one call at a time. A call made meanwhile, a parallel tool call for example, waits for that answer, the dialog's included. When the page does not answer a held check in time, the session's held calls of the next 2 seconds are refused without asking it again.
- A session shows at most one dialog every 5 seconds. After "Keep stopped", no answer or an error, only a new Resume press brings another.
- A page that cannot answer, answers without a valid proof, flips the overlay's state back or fakes the Resume click does not release a Stop the server has read. A Resume click it fakes before then brings the dialog too.

#### HTTP daemon mode

- Each session has its own Stop, key and controller name. The server has one menu bar item for all of them.
- One click on its **■ Stop agent** holds every session. That includes a session that starts after the click while the item still reads **■ Agent stopped** (another client, or one that reconnects), even when every session it held has ended by then.
- **▶ Resume agent** in its menu lets every session go on. **▶ Resume** on a session's page, confirmed in the dialog, lets only that session go on. The "STOPPED BY USER" answer says both.
- The item offers that Resume only while every session is held. When a page's Stop holds one session, the item keeps reading **■ Stop agent** for the others. To resume that session from the menu bar, click **■ Stop agent**, which holds every session, then choose **▶ Resume agent** in its menu, which lets them all go on. The "STOPPED BY USER" answer says so too.
- A session that has ended no longer counts, also when a call of it was still running as it ended.
- A page's Stop belongs to its session. Once every session has ended, the item keeps reading **■ Agent stopped** only if the last click on it was its Stop. Otherwise it reads **■ Stop agent** again, and the next session starts unheld.

#### Settings that weaken Stop

- `DAYLIGHT_VISUAL=0` turns Stop off, together with the overlay, the menu bar item and the risky-click wait.
- `DAYLIGHT_NO_HELPER=1` keeps the page's Stop but has no menu bar item, so there is no Stop or Resume outside the page. An agent held with no tab of its own left (you closed it) can then go on only after the server restarts.
- `DAYLIGHT_TEST_RESUME=1`, meant for tests only, gives page code a handle on the overlay (`window.__agentUI`) and lets it release a Stop without the dialog. `DAYLIGHT_TEST_UI=1`, also for tests only, gives only the handle. Never set either in normal use.

#### What Stop does not guarantee

- It cannot undo an action already taken. It holds only the actions that start after the server has read it.
- The page's Stop is read only from the agent's current tab. `safari_switch_tab` does not bring the tab it switches to forward, so the agent's current tab may be one you cannot see. The menu bar Stop works there.
- A Stop pressed in the page is lost when the page moves to another origin before the server has read it (a click that opens another site, for example). Session storage does not carry it to the other origin, and nothing polls for it. A click on the menu bar Stop is not lost that way.
- What the overlay keeps in a site's session storage stays there while the tab is on another site. When the tab comes back to that site, a Stop kept there holds the agent again: one the server never read, one you resumed there before the server read it, or one the server read and you resumed while the tab was away. The page shows Stopped, and the agent's next step there is refused until you resume.
- When a page's overlay cannot answer and the server holds no Stop, the action runs: a broken overlay never blocks the agent on its own. That includes the next step after a Stop and a Resume pressed on the page before the server read the Stop, when the page's answer, which carries the proof, times out: that step runs without the dialog. The step after it is then refused with no dialog, although the pill still says a dialog will ask: resume again.
- A menu bar Stop lives in the server and ends with it. When the server restarts (it crashed, launchd's KeepAlive restarted the HTTP daemon, or your MCP client restarted it), the new item reads **■ Stop agent**, and that Stop no longer holds the agent's next action.

#### What a hostile page can still do

A hostile page, meaning any script in the agent's tab, can still:

1. Hide, remove, cover or restyle the overlay's host element, which sits in the page's DOM. For example, it can make the host transparent over a button of its own, so that a click you meant for the page lands on Resume (the dialog then asks you). Or it can keep its own popover above the overlay between re-raises (twice a second, and once a second for the small Stop).
2. Swallow your Stop click or Esc with its own capture-phase listener, so that Stop never registers on that page, or draw a fake overlay.
3. Break the overlay's script on that page, for example by throwing from a patched DOM method or getter, or by making `document` non-extensible. Or answer every cue in place of the overlay: with a Proxy as `document`'s prototype it answers for any controller name, the session's included, on its first document, so no real overlay or Stop exists on that page. The overlay's cues then fail or get the page's answers, and actions still run unless the server already holds a Stop. The bare Stop check that follows fails on such a page too. Of any answer the server keeps only finite numbers, and it waits at most 1 second for a glide a page reports, so such a page cannot break the overlay of later pages or stall the agent.
4. Clear or change what the overlay keeps in session storage (`sessionStorage.__agentStop`) just before that page navigates: a Stop the server had not read yet, a Stop you resumed before the server read it, or the wait for your answer to a Resume (see [Resume on the page](#resume-on-the-page)).
5. Find the overlay's controller (`Object.getOwnPropertyNames(document)` shows its `__dl…` name) and call it. That lets it put other words in the pill, move or hide the arrow, set Stop, or use up a Resume you have just clicked, so that the agent stays stopped. Before the server has read your Stop, it can also let that Stop go, also after you pressed Resume, and the agent then goes on with no dialog. It cannot replace or delete the controller, or read the key or reach the overlay's shadow root through it. But each Resume it uses up gives it a proof for a nonce of its own choosing. The proof is a 32-bit FNV-1a hash, so two such proofs are enough to work out the session's key offline. A proof alone releases nothing: the dialog still asks you. A Stop it sets this way turns the menu bar item to **■ Agent stopped** once the server reads it, when every session is then held. A click you meant for the item's Stop then only opens its menu, and only its **▶ Resume agent** entry resumes.
6. While it answers in place of the overlay (3), read every spec the server sends: what item 8 lists, plus the nonce and whether the server holds a Stop. With the session's key (5), its answers can carry valid proofs, so the dialog asks you each time the agent tries to act. "Keep stopped" keeps the Stop.
7. If its scripts patched built-in functions or DOM prototypes before the agent's first action on that document (a page's own scripts always run first), see what the overlay's install passes to them: the closed shadow root through a patched `attachShadow`, the agent's name and your extra risky and secret words through a patched `String` or `RegExp`, and the Stop button's click listener through a patched `addEventListener`. Calling that listener with a fake event fakes a click on the button. A faked Resume leaves a valid proof, so the dialog asks you (at most once every 5 seconds), whether or not the server has read your Stop, and "Keep stopped" keeps it. On a page you do not trust, use the menu bar Stop, which no page reaches.
8. Read what the overlay is sent: the agent's `why` (cut to 80 characters), selectors, refs, click text, key names and file names, and, for an ordinary field of its own, the preview of at most 28 characters of what is typed, which that field receives anyway.
9. Defeat the risky-click wait on its own buttons, through their labels or by patching `RegExp` before the overlay is installed.

#### How the overlay is hardened

Against the rest, the overlay is hardened:

- There is no global handle outside test mode. The controller is a property of `document` with a random name per session. Once the overlay has set it, it cannot be written, redefined or deleted, and it answers only with strings.
- Specs and the overlay's state have no prototype, so getters a page puts on `Object.prototype` see neither.
- The key travels only as character codes in an argument that only the overlay's first build on a page reads. The proof is hashed with operators only, so no built-in function, patched or not, sees the key.
- The overlay's own nodes and its shadow root get private copies of their prototypes when it is installed, so DOM methods a page patches later never see them.
- Typed secrets, card and ID numbers, and text typed into another site's frame never reach the page through the overlay.
- None of this decides a Resume: that takes your choice outside the page, in the dialog or in the menu bar.

### The risky-click wait

- A click or double-click on an element whose name contains a risky word turns the arrow red and adds "may be irreversible" to the pill. The overlay then waits `DAYLIGHT_RISK_MS` (500 ms by default) while Stop still works, and the server checks Stop again before the action.
- A key press is risky when it may send: Enter or Space on a risky button or link, Enter in a form whose first submit button is risky, and Enter with a modifier, in a text area or editor, or in a field outside any form, when a risky button is near it.
- A click on a checkbox, radio, switch or form field is never risky, whatever its label says.
- The built-in words are English: send, pay, buy, purchase, checkout, place order, complete order, delete, remove, confirm, publish, post, transfer, unsubscribe, deactivate, close account, reset, submit.
- `DAYLIGHT_RISKY_WORDS` adds words or phrases in any language. Each is trimmed. They match as whole words, ignoring case and accents; the dotless i (U+0131) reads as i.
- Risky-click detection is a heuristic. It misses buttons in other languages, unless you add their words, and buttons named some other way. A hostile page can also defeat it on its own buttons (item 9 in [What a hostile page can still do](#what-a-hostile-page-can-still-do)).

## Known considerations

### Allow JavaScript from Apple Events

Daylight needs Safari's **Allow JavaScript from Apple Events** (Safari → Settings → Developer). While it is on, any app you have allowed to control Safari (System Settings → Privacy & Security → Automation) can run JavaScript in your tabs. Turn it off when you are not using Daylight or a similar tool.

### Local state

Daylight keeps its state in `~/.daylight-mcp`: its record of which pages its agents opened, the HTTP daemon's session id, the startup banner's state and the focus-restore trace. An installed safari-mcp keeps its own in `~/.safari-mcp`.

### The native helper

`daylight-helper` is ad-hoc signed with the identifier `daylight-mcp.helper` and the Apple Events entitlement.

macOS checks Automation, Accessibility and Screen Recording for the app your MCP client runs in, which started node, which started the helper. Grant them to that app, never to `daylight-helper`, whose identifier then decides no permission.

When the server runs under launchd, with no app above it, grant them to node, the program the job runs. If a screenshot or native input still fails, grant them to `daylight-helper` too. `safari_doctor` shows which check fails and names the binary to grant.

Started with `--stop-button`, the helper only shows the menu bar item: Stop, or, while an agent is held, a menu with Resume. It prints a line for each Stop click and each Resume chosen. That needs no permission.
