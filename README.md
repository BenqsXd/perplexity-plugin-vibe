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

Call `session`. It attaches, or restarts the app, by itself:

- app already listening — attaches.
- app not running — the plugin launches it with a debugging port.
- app running normally, without a port — the plugin restarts it with the port.
  Anything typed and unsent in the app is lost, and the tool result says the
  restart happened. Set `PERPLEXITY_NO_AUTORELAUNCH=1` to turn that into a
  refusal instead, then start the app through `relaunch` when convenient.

## Tools

| Tool | What it does |
|---|---|
| `ask` | Ask Perplexity; returns the answer, sources, thread link. Takes `mode`, `model`, `effort`, `harness`, `allow_credits`, `sources`, `search_focus`, `incognito` |
| `models` | Models and query modes available on the account |
| `session` | App path, port state, and whether the account session answers |
| `threads` | Recent threads |
| `spaces` | Perplexity Spaces |
| `computer_tasks` | Computer (agentic browser) tasks on the account |
| `files` | Files attached to the account |
| `tasks` | Scheduled Perplexity Tasks |
| `credits` | Credit balance, out-of-credits state, what it blocks, renewal date |
| `worker_send` | Message a named Perplexity worker; keeps a transcript per worker |
| `worker_history` / `worker_list` / `worker_reset` | Inspect or forget workers |
| `raw` | Any `/rest/` or `/api/` GET or POST through the app session |
| `status` | App path, port, one round-trip check |
| `relaunch` | Restart the app with a debugging port |

Modes: `copilot` (Pro search, default), `concise`, and `asi` (Computer).

## Routing model and effort

Two routing paths, both measured against the live app:

**Search (`copilot`, `concise`)** sends `model` as `model_preference`. The
account's entitled default (`pplx_pro` here) is honoured and echoed back. Other
catalog ids, including the `*thinking` variants, are recorded by the server as
`user_selected_model` but resolved to the default; the app's own UI does exactly
the same, so this is an account entitlement, not a plugin limitation. The tool
prints the model that actually ran.

**Computer (`asi`)** routes exactly. The plugin builds the app's own
`mode_config`:

- `harness: light | standard | high | ultra` resolves from the account's harness
  table (`light` → `pplx_asi_sonnet` at `medium`, `ultra` → `pplx_asi_fable_5` at
  `high`).
- `model` + `effort` (`minimal|low|medium|high|xhigh|max`) sets
  `orchestrator_model` and `orchestrator_effort` directly.

Verified: `harness: ultra` → `pplx_asi_fable_5`, `model: pplx_asi_gpt_6_2_astra`
+ `effort: low` → that model. `maximum` is rejected by the server (400); the
accepted enum is the one above.

Computer spends credits, and this account reports `locked_reason:
insufficient_credits`, so `asi` is refused unless you pass `allow_credits: true`.
With credits available the same call runs at the routed model and effort.

## Skills and agent

- `perplexity:use` — the full manual: tools, free vs credit models, reasoning
  levels, benchmark ranking, agents and workers, failure playbook
- `perplexity:setup` — app lifecycle and diagnosis
- `perplexity:ask` — when to delegate and how to shape the request
- `perplexity:review` — independent review of a diff or design decision
- `perplexity:delegate` — subagent for self-contained research tasks

Default policy everywhere: free search models and modes first; credit-spending
features only when the user asks for them explicitly.

## Limits

- Web-app endpoints, not a public API. Perplexity can change them; endpoint
  strings live in `server/api.mjs`.
- Plan quotas and rate limits apply and surface as tool errors verbatim.
- Search modes (`copilot`, `concise`) spend no credits: a full ask left
  `balance_cents` byte-identical. Computer (`asi`) spends them and refuses when
  the balance is out, with `locked_reason: "insufficient_credits"`.
- Call `credits` to see the balance and what a shortfall blocks, instead of
  guessing from an app prompt.
- The app must be running with a debugging port, which the plugin arranges. That
  port is a local CDP endpoint: any local process that finds it can drive the
  app.

## Security

Nothing is copied out of the app: no cookies, no tokens, no profile. The plugin
only evaluates fetches in the app's own page, and the app's main process
authenticates them. Delete nothing to sign out; use the app's own sign-out.
