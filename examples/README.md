# Daylight Examples

Practical examples showing how AI agents use Daylight's tools through the Model Context Protocol.

**What Daylight gives an agent:**
- Your real Safari with all existing logins (Gmail, GitHub, Slack -- already authenticated)
- A visible overlay on every action: an arrow on the target, a status pill with the agent's reason, and a Stop button for you
- 98 tools covering navigation, forms, screenshots, network, storage, accessibility, and more
- Its own tabs, never yours: by default the agent works only in tabs it opened

## Examples

| Example | Description |
|---------|-------------|
| [Screenshot and Analyze](screenshot-and-analyze.md) | Take screenshots, capture specific elements, and export PDFs |
| [Form Automation](form-automation.md) | Detect forms, fill fields, select dropdowns, and submit -- works with React/Vue/Angular |
| [Data Extraction](data-extraction.md) | Extract tables, links, meta tags, and structured data from any page |
| [Network Monitoring](network-monitoring.md) | Capture API calls, inspect request/response details, and mock network responses |
| [Multi-Tab Workflow](multi-tab-workflow.md) | Safely manage multiple tabs without touching the user's existing tabs |

## How to read these examples

Each example shows MCP tool calls as JSON objects with:
- `tool` -- the tool name (prefixed with `safari_`)
- `arguments` -- the parameters passed to the tool

In practice, your MCP client (Claude Code, Cursor, etc.) sends these as standard MCP `tools/call` requests. The JSON format shown here is the arguments object.

Tools that show the arrow also take an optional `why`, a short purpose shown to the user in the status pill:

```json
{ "tool": "safari_click", "arguments": { "text": "Save changes", "why": "to save the settings" } }
```

## Tool prefix

When used through an MCP client, tools are typically prefixed with the server name. For example, with the server added as `daylight`:
- Claude Code: `mcp__daylight__safari_navigate`
- Direct MCP: `safari_navigate`

The examples below use the short form (`safari_navigate`) for readability.
