# Perplexity plugin for Vibe — design

Date: 2026-12-07
Status: awaiting approval

## Intent

Let Vibe delegate work to Perplexity under the user's existing Pro subscription:
no API key, no API billing, no credits. The counterpart of `openai/codex-plugin-cc`,
which lets Claude Code hand tasks to the `codex` CLI and therefore to its
subscription-billed models.

## Why

The Codex plugin is valuable because it routes model work through a subscription
the user already pays for. Perplexity is the same trade: web-grounded answering
and access to its hosted frontier models, already paid for. Vibe should be able
to use that capacity for research, second opinions, adversarial review and long
context passes without a second bill.

## Goals

- Authenticate with the user's Perplexity session. No API key, no credits.
- Expose the Pro feature surface as Vibe MCP tools, not as scraped UI.
- Model selection, source modes, file attachments, follow-ups and threads.
- Long-running work (deep research, Computer tasks) without blocking the turn.
- Actionable, loud failure when the session expires or an endpoint moves.
- Keep the session secret out of the repo and out of transcripts.

## Non-goals

- Credit-metered features: image/video generation, credit-priced model upgrades.
  The plugin reports entitlement instead of spending credits silently.
- Enterprise/organization administration endpoints.
- Reading cookies out of the user's Chrome or the desktop app's storage.
- Being a coding agent. Perplexity cannot edit local files; Vibe keeps that job.

## Anti-goals

- Spending credits without an explicit tool argument saying so.
- Requiring the Perplexity desktop app to be running.
- Storing the session token in the plugin directory or in git.

## What I measured (2026-12-07, this machine)

| Probe | Result |
|---|---|
| `Perplexity` on PATH / npm global / CLI | none |
| Desktop app | MSIX `PerplexityAI.PerplexityApp_2026.12.2726.0`, FullTrust, Electron 45 / Chrome 156, renderer origin `http://perplexity.localhost` |
| App local HTTP port | none; `pplx-sandbox-svc.exe` listens on nothing |
| App relaunch with `--remote-debugging-port=9222` | works, CDP reachable |
| App cookies (via CDP `Network.getAllCookies`) | `cf_clearance`, `__cf_bm`, `pplx.edge-sid`, `pplx.edge-vid`, `AWSALB` — no session token |
| `fetch()` to `https://www.perplexity.ai/rest/...` from app renderer | `TypeError: Failed to fetch`; CSP blocks it, and the app's API traffic is not visible on the renderer network at all |
| `curl` to `/rest/thread/list_ask_threads` | `403`, Cloudflare "Just a moment" |
| agent-browser 0.45.0 + Chrome 149 on `https://www.perplexity.ai` | page loads, no challenge |

Conclusion: the app keeps its auth outside the renderer cookie jar and blocks
renderer cross-origin calls; Node cannot pass Cloudflare's fingerprint check.
The only durable transport is a fetch executed **inside a real Chromium page on
the perplexity.ai origin**, where cookies, `cf_clearance` and TLS fingerprint all
belong to that browser.

## Approaches considered

**A. Node HTTP client with a harvested cookie.** Fastest per call, no browser
process. Dies at Cloudflare: tested 403 on a plain POST. Rejected on evidence.

**B. Page-context fetch over CDP in a Chromium the plugin owns.** The page at
`https://www.perplexity.ai` performs the REST/SSE call with `credentials:
include`; the plugin reads results back over CDP. Cookies, clearance and TLS are
native. Streaming is reconstructed by polling a page-scoped buffer. Chosen.

**C. UI automation (type into the box, scrape the answer).** Most fragile and
slowest. Kept only for the one-time login and for `/perplexity:setup`
diagnostics: it is the best way to prove the session works end to end.

**D. Attach to the desktop app's session.** Investigated and dropped: no auth
material in the renderer cookie jar, CSP blocks page-origin calls, and the API
traffic is main-process only. Revisitable if Perplexity ships a local API.

## Decisions taken

- Transport: B. Dedicated Chromium profile owned by the plugin, headed on first
  login, headless afterwards, launched by the plugin (not by agent-browser at
  runtime; agent-browser is used only by the setup skill).
- Browser binary resolution order: `PERPLEXITY_CHROME`, then the Chrome that
  agent-browser installed, then system Chrome/Edge.
- Profile lives in `PLUGIN_DATA/profile`, so the session survives plugin
  updates and never sits in the repo. The plugin never calls `state save` with
  cookies into the repo.
- Zero runtime dependencies. Node 24 is present and has global `WebSocket`, so
  the CDP client, SSE parser and MCP stdio server are plain ESM.
- MCP server is synchronous-per-call for `ask` but yields progress notifications
  while the SSE stream runs, so a 90-second research answer is visibly alive.
- Long jobs (deep research, Computer tasks) get id-based tools: start, poll,
  fetch result. Mirrors `/codex:status` + `/codex:result`.
- Credits: any tool that could spend credits takes `allow_credits: true`,
  default false, and refuses with a clear message otherwise.

## Surface to expose

Mapped from the app bundle's own endpoint strings (`/rest/...`), personal-account
subset only. Each row is one MCP tool unless noted.

| Area | Endpoint(s) | Tool |
|---|---|---|
| Ask, search mode | `POST /rest/sse/perplexity_ask` | `ask` |
| Ask, deep research | same, research params | `research` (job) |
| Follow-up in thread | same, thread/entry ids | `follow_up` |
| Models and limits | models/usage endpoints | `models`, `usage` |
| Threads | `/rest/thread/list_ask_threads`, thread get/delete | `thread_list`, `thread_get`, `thread_delete` |
| Files as context | `/rest/assets/`, `/rest/sse/attachment_processing/subscribe` | `attach_file` |
| Spaces / collections | `/rest/spaces/`, `/rest/collections/` | `space_list`, `collection_list` |
| Automations | `/rest/tasks/`, `/rest/automations/` | `automation_list`, `automation_create` |
| Computer (agentic) | `/rest/computer/tasks/`, `/rest/thread/list_computer_tasks` | `computer_task_start`, `computer_task_get` |
| Connectors | `/rest/connector-service/connectors/`, `/rest/connections/` | `connector_list` |

Exact payload shapes are derived empirically after login by recording one real
ask through the UI (HAR via agent-browser) and diffing against the bundle's
request builder, not guessed.

## Plugin shape

```
perplexity/
  plugin.json                       # Agent Plugins 1.0 + ai.mistral.vibe extension
  mcp.json                          # stdio server: node ${PLUGIN_ROOT}/server/index.mjs
  server/                           # zero-dep ESM
    index.mjs                       # MCP stdio, JSON-RPC
    tools.mjs                       # tool schemas + dispatch
    browser.mjs                     # launch/attach Chromium, port file, lifecycle
    cdp.mjs                         # minimal CDP client (global WebSocket)
    api.mjs                         # page-context fetch, JSON + SSE, chunk polling
    session.mjs                     # login state, diagnostics, expiry
  skills/
    setup/SKILL.md                  # login, diagnose, repair
    ask/SKILL.md                    # when and how to delegate
    review/SKILL.md                 # diff/design review through Perplexity
  ai.mistral.vibe/
    agents/delegate.toml            # perplexity:delegate subagent
```

Skills are named `perplexity:<skill>`, the subagent `perplexity:delegate`, MCP
tools `perplexity.<tool>`.

## Staging

- 0.1 Engine, session, `ask`, `models`, `usage`, setup skill. Shippable.
- 0.2 `follow_up`, threads, `attach_file`.
- 0.3 `research` job, progress notifications.
- 0.4 `computer_task_*`, `automation_*`, spaces, collections, connectors.
- 0.5 `review` skill, `perplexity:delegate` subagent, docs.

## Verification

- A real question answered through the MCP tool, matched against the same
  question in the UI, citation URLs differing legitimately.
- Two different hosted models, proving model selection is honoured.
- A dead session (profile wiped) produces one clear message naming the fix, not
  a stack trace.
- Plugin loads in Vibe with no diagnostics; `/reload` picks it up.
- Credit-gated tool refuses without `allow_credits`.

## Risks

- Unofficial endpoints. Any change breaks a tool; endpoint strings live in one
  module so repair is a one-file edit.
- Terms of service: the plugin drives the user's own account at human-ish rates.
  No bulk scraping, no account sharing.
- Session secret at rest in `PLUGIN_DATA/profile`; readable by the user account
  only, never committed.
- Plan quotas and rate limits surface as errors; the plugin reports them as-is.

## Open questions for the builder

- Which model ids this plan may select without credits; read from the models
  endpoint rather than hardcoding.
- Whether Computer tasks are credit-gated on this plan; probe once, then gate.

## Amendment, same day: transport is a Chrome extension, not CDP

The CDP route in the section above was built, then killed by four findings:

1. Chrome 136+ ignores `--remote-debugging-port` when `--user-data-dir` is the
   default profile, so the user's real Chrome cannot be attached without
   relaunching it into a different data directory.
2. Copying the profile to another directory makes Chrome drop session cookies:
   app-bound encryption does not decrypt outside the original data directory,
   so `__Secure-pplx.session.<account>` disappeared while tracking cookies were
   silently re-issued.
3. Google OAuth refuses to complete inside an automation-controlled Chromium, so
   signing a plugin-owned profile in by hand also failed.
4. The desktop app's session is main-process only: no auth cookie in its CDP
   cookie jar, and its renderer origin `perplexity.localhost` cannot fetch the
   API.

Final transport: an MV3 extension loaded in the user's own Chrome. The MCP
server runs a localhost bridge (`server/bridge.mjs`, port 47821, no token); the
extension long-polls for jobs, executes them with `credentials: include`, streams
SSE progress back, and falls back to `chrome.scripting.executeScript` in an open
perplexity.ai tab when a request needs the site's exact origin.

Verified end to end against a throwaway Chrome profile: extension loads through
`Extensions.loadUnpacked`, polls the bridge, completes a `GET /rest/models/config/v2`
job (HTTP 200, 43 KB) and a full `POST /rest/sse/perplexity_ask` stream
(`COMPLETED`, answer text, 10 sources).

Consequences for the earlier design: `browser.mjs`, `cdp.mjs` and `page.mjs` are
deleted, the `login` and `stop` tools are gone, and `setup` is now "load the
extension once, keep Chrome running". Everything else — payloads, modes, model
catalog, tool surface, skills, subagent — carries over unchanged.

## Amendment 2: transport is the desktop app's own renderer

The extension route was scrapped at the user's direction ("communicate to the
desktop app only"). It turned out the app was the right transport all along, and
the earlier investigation had missed it by testing absolute URLs:

- The app serves its UI from `http://perplexity.localhost` and its main process
  **proxies `/rest/*` with the account's credentials**. A relative
  `fetch('/rest/thread/list_ask_threads')` from the app's own page returns the
  account's threads, and `/rest/sse/perplexity_ask` streams a real answer.
- No cookies, no tokens, no profile copies. The plugin evaluates fetches in the
  app's page over CDP and the app authenticates them.

Final shape: `server/app.mjs` finds the installed MSIX app, launches it with
`--remote-debugging-port=9222` when it is not running, and refuses politely when
it is running without a port (`relaunch` fixes that). `server/api.mjs` drives the
in-page ask job; `server/tools.mjs` exposes the verified surface.

Verified through the app proxy: `ask` (COPILOT, real answer, 10 sources, thread
link), `models`, `threads`, `spaces`, `computer_tasks`, `files`, `tasks`,
`models/modes`, `thread/list_recent`. Not available through the proxy:
`automations` and `connector-service` (401), deep research and Computer task
creation (the proxy rejects or ignores their payloads), and model selection
(`model_preference` is resolved server-side to the account default, reported
back as `display_model`). `raw` remains as the escape hatch.

Deleted: the extension, `server/bridge.mjs`, `server/browser.mjs`,
`server/page.mjs`. The plugin now depends on the desktop app and nothing else.

## Amendment 3: model and effort routing

Routing was researched against the live app, not guessed. Findings:

1. The app's own model picker writes
   `pplx.local-user-settings.preferredSearchModels-v1 = {"search":"<id>"}` and the
   submit path sends that id as `params.model_preference`. The plugin does the
   same directly.
2. For **search** modes the server records the pick as `user_selected_model` but
   resolves the answer to the account default (`turbo` / `pplx_pro`). The app's
   own UI produces the identical result (`user_selected_model: gpt6_2_sol`,
   `display_model: turbo`), so this is an entitlement, not a plugin defect.
   Only entitled ids are honoured; `pplx_pro` echoes back.
3. The **Computer** path (`mode: "asi"`) carries routing in `params.mode_config`,
   whose wire shape is `{version:1, harness_mode}` or
   `{version:1, orchestrator_model, orchestrator_effort}`. Verified echoes:
   `harness ultra → pplx_asi_fable_5`, `pplx_asi_gpt_6_2_astra + low →
   pplx_asi_gpt_6_2_astra`, `harness light → pplx_asi_sonnet`.
4. Effort enum accepted by the server: `none`, `minimal`, `low`, `medium`,
   `high`, `xhigh`, `max`. `maximum` returns HTTP 400. Harness presets come from
   `computer_harness.modes` in `/rest/models/config/v2`
   (light: sonnet/medium, standard: opus/medium, high: gpt-6.2-astra/medium,
   ultra: fable-5/high).
5. Computer runs are credit-metered: blocked entries carry
   `locked_reason: "insufficient_credits"`. This account has none, so `asi`
   refuses unless `allow_credits: true`, matching the design's no-silent-credits
   rule.

Implemented: `buildAskPayload` builds `mode_config` from `harness` or
`model`+`effort` for `asi`, `effort`/`harness`/`allow_credits` are tool
arguments, the driver captures `locked_reason`, and the answer reports the
model that actually ran (`routed model:`), never the requested one.

## Amendment 4: the app heals itself

Electron ignores `--remote-debugging-port` on a second launch, so a normally
started app cannot be attached. Instead of refusing, `ensureApp` now restarts the
app with the port when it finds a running process without one, and reports
`restarted: true` so tools can say so. `PERPLEXITY_NO_AUTORELAUNCH=1` restores
the old refusal, and one explicit retry covers the race where the app is caught
mid-shutdown.

Verified from the installed plugin: kill the app, start it normally (no flag),
call `session` → `debugging port: 9222 open`, `note: the app was running without
a debugging port, so the plugin restarted it just now`, threads/models 200.
`ask` in the same state answers and prepends the same note. With the opt-out
set, the call returns `APP_NO_CDP` and the app is left untouched.

## Amendment 5: credit state is visible, not guessed

The app's "refill credits" prompt is about Computer, not search. Measured at the
moment it appeared: `balance_cents: -4.637381127645`, `is_out_of_credits: true`,
`is_out_of_budget: true`, `budget_type: "credit"`, `credit_grants: []`,
`auto_topup_enabled: false`, `renewal_date_ts` → 2026-12-26, and
`requires_explicit_resume_after_credit_refill: true`. Both `copilot` and
`concise` asks still returned `COMPLETED` and left `balance_cents`
byte-identical, so search is not credit-metered on this account.

Added a `credits` tool over `/rest/billing/credits/balance` and
`/rest/billing/asi-access-decision`, and a credit line in `session`. The tools
now name the exact blocker instead of echoing an app prompt.

## Amendment 6: full usage skill and persistent workers

`skills/use/SKILL.md` is the operating manual: every tool, the free/credit split,
every model with its reasoning levels, a benchmark-sourced intelligence ranking,
agent and worker patterns, and the failure playbook. Free-by-default is stated
as a hard rule there and in the `perplexity:delegate` agent.

Workers close the messaging gap the app's follow-up route leaves open. The app
keeps the thread on a follow-up (`existing_uuid` + `read_write_token` +
`parent_context_uuid`) but does not carry prior turns, which the model itself
reported ("I need the prior context"). So `server/worker.mjs` stores a per-worker
transcript in `PLUGIN_DATA/workers.json` and replays a bounded slice into each
ask. `worker_send` messages a worker, `worker_history` reads it, `worker_reset`
forgets it. A per-worker promise chain serializes concurrent calls; without it,
a batched pair of sends both saw an empty transcript and the second forgot the
first.

Verified: turn 1 "remember 47" → "Remembered: 47"; turn 2 "which number" → "47";
`worker_history` shows 4 turns. Master↔worker messaging also exists natively in
Vibe (`agents.spawn` + `agents.send_message`), which the skill documents.

Readiness before publishing: MCP handshake and 16 tools, session, credits, ask,
models, worker round trip, app auto-restart, skills frontmatter matching their
directories, plugin.json v2.0.0, installed to `~/.vibe/plugins/perplexity`.

### Ranking source correction

The first intelligence ranking in `skills/use` used scraped v4-index numbers and
over-ranked Claude Opus 5.5. Replaced with the operator-supplied table scored on
AA index v5 and LiveBench 2.0 at highest reasoning level: Fable 5.2 (64.8)
leads, then GPT-6.2 Astra (62.2), Gemini 4 Neon (61.5), Gemini 4 Carbon (60.1),
Opus 5.5 (59.1), Sol (57.3), Sonnet 5.5 (54.7), Hydrogen (54.1), Kimi K3 (43.6),
Grok 4.7 (35.0), GLM 5.3 (32.0), Nemotron 3.5 (14.0), Computer-1 (N/A). Skills
now map each entry to its search and Computer ids.
