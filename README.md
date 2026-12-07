# Perplexity plugin for Vibe

Delegate work to Perplexity from Vibe using the Pro plan you already pay for,
with no API key and no API billing. The plugin drives the Perplexity **desktop
app**: the app's renderer reaches the Perplexity API through its own main
process, which attaches the account's credentials, so every request runs exactly
as the app's own UI would.

## How it works

```
Vibe ──MCP stdio── server/index.mjs ──CDP── Perplexity app main window
                                             │  fetch /rest/...
                                             └── main process (auth) ──> perplexity.ai
```

The app serves its UI from `http://perplexity.localhost` and proxies `/rest/*`
through the main process with the signed-in session. The plugin evaluates
`fetch('/rest/...')` inside that page: same origin, same credentials, no cookies
to copy, no browser profile to manage. The desktop app must be running with a
debugging port; the plugin opens it that way, and `relaunch` fixes an app that
was started normally.

## Install

Copy this directory to `~/.vibe/plugins/perplexity` (or
`<project>/.vibe/plugins/perplexity`), then start a new Vibe session so plugins
are rescanned.

Requires Node 18.18+ (Node 24 provides the global `WebSocket` used for CDP) and
the Perplexity desktop app. If the app lives somewhere unusual, set
`PERPLEXITY_APP_EXE`.

## First run

Call `session`. Outcomes:

- `session: working` — done.
- `app is running without a debugging port` — call `relaunch`; anything unsent
  in the app is lost.
- app not running — the plugin launches it with a debugging port itself.

## Tools

| Tool | What it does |
|---|---|
| `ask` | Ask Perplexity; returns the answer, sources, thread link. Takes `mode`, `sources`, `search_focus`, `incognito`, `model` |
| `models` | Models and query modes available on the account |
| `session` | App path, port state, and whether the account session answers |
| `threads` | Recent threads |
| `spaces` | Perplexity Spaces |
| `computer_tasks` | Computer (agentic browser) tasks on the account |
| `files` | Files attached to the account |
| `tasks` | Scheduled Perplexity Tasks |
| `raw` | Any `/rest/` or `/api/` GET or POST through the app session |
| `status` | App path, port, one round-trip check |
| `relaunch` | Restart the app with a debugging port |

Modes: `copilot` (Pro search, default) and `concise`. Deep research and
Computer run only in the app UI; the app's proxy rejects their payloads.

**Model selection is advisory.** The app resolves the model server-side from the
account's own preference and reports the resolved one in `display_model`; a
`model` argument is forwarded but the app may ignore it. `models` is still the
way to see what the account has.

## Skills and agent

- `perplexity:setup` — app lifecycle and diagnosis
- `perplexity:ask` — when to delegate and how to shape the request
- `perplexity:review` — independent review of a diff or design decision
- `perplexity:delegate` — subagent for self-contained research tasks

## Limits

- Web-app endpoints, not a public API. Perplexity can change them; endpoint
  strings live in `server/api.mjs`.
- Plan quotas and rate limits apply and surface as tool errors verbatim.
- No tool spends credits.
- The app must be running with a debugging port, which the plugin arranges. That
  port is a local CDP endpoint: any local process that finds it can drive the
  app.

## Security

Nothing is copied out of the app: no cookies, no tokens, no profile. The plugin
only evaluates fetches in the app's own page, and the app's main process
authenticates them. Delete nothing to sign out; use the app's own sign-out.
