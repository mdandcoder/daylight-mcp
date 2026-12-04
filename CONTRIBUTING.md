# Contributing to Daylight

Thanks for helping. Daylight is a fork of [safari-mcp](https://github.com/achiya-automation/safari-mcp) that adds a visible overlay and a Stop / Resume hold to its Safari automation. Report bugs here, including bugs in code that came from safari-mcp.

## Layout

```
index.js              MCP server: tool definitions and routing
visual-cursor.mjs     the overlay (arrow, status pill, Stop / Resume), wrapped around the tools
safari.js             Safari automation: AppleScript, page JavaScript, native input
mcp-helpers.js        helpers injected into each page (element lookup, clicks)
daylight-helper.swift the native helper: a long-running AppleScript runner plus accessibility and key input,
                      and (--stop-button) the menu bar Stop / Resume
scripts/              postinstall (re-signs the helper), build-helper.sh, contract checks
test/, tests/         unit tests (node --test)
e2e/                  end-to-end tests that drive a real Safari
demo/, media/         the demo page and video
extension/            safari-mcp's Safari extension, kept unchanged for upstream's unit tests
```

Daylight neither ships nor uses `extension/`, and the extension bridge in `index.js` stays off. Leave both as they are.

## Setup

You need macOS 13 or later, Safari, and Node.js 20 or later. Fork the repository on GitHub, clone your fork, and run `npm install` in it.

Then turn on Safari → Settings → Advanced → **Show features for web developers**, and Safari → Settings → Developer → **Allow JavaScript from Apple Events**.

## Run and test

```bash
node index.js     # the MCP server on stdio; point an MCP client at it to try a change
npm test          # unit tests
npm run lint      # ESLint (CI fails only on no-undef)
sh e2e/run.sh     # end-to-end tests in your real Safari, see e2e/README.md first
```

## The native helper

`daylight-helper` is committed as a prebuilt universal binary (arm64 and x86_64, macOS 13 and later), ad-hoc signed as `daylight-mcp.helper` with `daylight-helper.entitlements`. After changing `daylight-helper.swift`, rebuild it with:

```bash
sh scripts/build-helper.sh
```

It needs the Swift compiler from Xcode or the Command Line Tools. Do not commit a binary from a bare `swiftc` build: it runs only on Macs like the one that built it, and `test/helper-binary-portability.test.mjs` fails on it.

## Pull requests

1. Branch from `main` and keep each pull request to one fix or feature.
2. Add or update a test that fails without your change.
3. Run `npm test`. If you changed page actions or the overlay, run the end-to-end tests too.
4. Add an entry under `## [Unreleased]` in `CHANGELOG.md` for anything users can notice. CI asks for one when `index.js`, `safari.js`, `mcp-helpers.js` or `transport.js` change; a maintainer can apply the `skip-changelog` label when nothing user-visible changed.
5. A new tool needs a row in the README's tool table, with the counts updated. `test/doc-tool-count.test.mjs` checks them.

## Code style

- Plain JavaScript ES modules, no build step.
- Few dependencies. A new one needs a good reason.
- English in code, comments, commit messages and docs.
- Keep the overlay's promises: every tool that acts on a page passes the Stop check, the overlay takes no clicks except on its Stop button, typed text reaches the page only as the preview or the length that SECURITY.md describes, `window.__agentUI` exists only in test mode (`DAYLIGHT_TEST_RESUME` or `DAYLIGHT_TEST_UI`), and a failure to draw the overlay never blocks an action; only the user's Stop does.

## Code of Conduct

This project follows the [Contributor Covenant](CODE_OF_CONDUCT.md).

## Security

Please report vulnerabilities privately, as [SECURITY.md](SECURITY.md) describes, not in an issue.
