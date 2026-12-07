---
name: use
description: How to drive the Perplexity plugin completely - every tool, mode and model, which of them are free on the Pro plan and which spend credits, every reasoning level each model exposes, an intelligence ranking from public benchmark scores, and how to summon workers and subagents. Use whenever the user asks Perplexity to research, compare, review, delegate, or run an agent task.
---

# Using Perplexity from Vibe

Perplexity runs through the desktop app, using the account's own session. No API
key, no per-token bill. Credits exist only for Computer.

## Non-negotiable defaults

1. **Free first.** Call `ask` / `worker_send` with `mode: "copilot"` (default) and
   no `model`, or `model: "pplx_pro"`. This costs nothing.
2. **Never spend credits without an explicit instruction.** `mode: "asi"`
   (Computer) and `allow_credits: true` are only for a user who asked for
   Computer, a harness preset, or an effort level in so many words.
3. **Report what ran, not what was asked.** Every answer prints
   `routed model:`. Trust it; the server resolves the model and sometimes
   overrides the request.
4. **Call `credits` before blaming a "limit".** Search does not consume credits;
   Computer does.

## Tools

| Tool | Purpose | Credits |
|---|---|---|
| `ask` | one question, web-grounded answer + sources | no (copilot/concise) |
| `worker_send` | message a named worker; keeps a transcript | no by default |
| `worker_history` / `worker_list` / `worker_reset` | inspect or forget workers | no |
| `models` | models, modes, defaults, harness presets | no |
| `session` | app attach state, sign-in, credit line | no |
| `credits` | balance, out-of-credits, what it blocks | no |
| `threads` | recent saved threads | no |
| `spaces` | Spaces on the account | no |
| `computer_tasks` | Computer task history | no (listing only) |
| `files` | files attached to the account | no |
| `tasks` | scheduled Perplexity Tasks | no |
| `raw` | any `/rest/` or `/api/` GET/POST | depends on endpoint |
| `status` / `relaunch` | diagnostics, app restart | no |

`ask` arguments: `query`, `mode` (`copilot` | `concise` | `asi`), `model`,
`effort`, `harness`, `allow_credits`, `sources` (`web`, `scholar`, `social`,
`finance`), `search_focus` (`internet`, `academic`, `writing`, `math`, `social`,
`finance`), `incognito`.

`raw` refuses anything outside `/rest/` and `/api/`, and anything but GET/POST.

**A timed-out answer is retrievable.** If `ask` or `worker_send` is cancelled because the host's tool budget expired (Vibe's `run_typescript` program budget is 60 s), the request keeps running in the app and the thread finishes. `threads` lists it; `raw { method: "GET", path: "/rest/thread/<uuid>" }` returns the whole thread, and the final answer sits in `entries[0].text` as the last `FINAL` chunk. Prefer this over re-asking: it costs nothing and keeps the answer's citations.

## What actually works through the app proxy

Verified against this app build. Do not promise more.

| Capability | Status |
|---|---|
| Search ask, copilot and concise | works, free |
| Follow-up in the same thread | works mechanically (`existing_uuid`, `read_write_token`, `parent_context_uuid`), but the server does not carry prior turns; use `worker_send` for memory |
| Computer (`asi`) routing | routes exactly, credit-metered |
| Computer execution | refused while `is_out_of_credits` |
| Deep research (`mode: research`) | rejected through the proxy (`HTTP 400`); app UI only |
| Study, Model council (`agentic_research`) | app UI only; council needs Max plan |
| Spaces, threads, files, tasks, computer task history | read works |
| Automations, connectors | `401` through the proxy |
| Model switching in search | only entitled ids route; `pplx_pro` does, others fall back to `turbo` |

## Models: free on the Pro plan

Search models. Free, plan-limited only. Reasoning level = which id you pass.

| Model | Standard id | Thinking id | Tier |
|---|---|---|---|
| Best/auto (default, routes) | `pplx_pro` | - | pro |
| Claude Sonnet 5 | `comet_browser_agent_sonnet` | - | pro |
| Claude Opus 4.8 | `comet_browser_agent_opus` | - | max |
| GPT-6.2 Sol | `gpt6_2_sol` | `gpt6_2_sol_thinking` | pro |
| GPT-6.2 Astra | `gpt6_2_astra` | `gpt6_2_astra_thinking` | max |
| Gemini 4 Neon | `geminineon` | `geminineonthinking` | pro |
| Gemini 4 Hydrogen | `gemini4hydrogen` | `gemini4hydrogenthinking` | pro |
| Claude Sonnet 5.5 | `claude55sonnet` | `claude55sonnetthinking` | pro |
| Claude Opus 5.5 | `claude55opus` | `claude55opusthinking` | max |
| Claude Fable 5.2 | `claudefable52` | `claudefable52thinking` | max |
| Kimi K3 | - | `kimik3thinking` | pro |
| GLM 5.3 | - | `glm_5_3_thinking` | pro |
| Grok 4.7 | `grok47` | `grok47thinking` | pro |
| Nemotron 3.5 Super VL | - | `nv_nemotron_3_5_super` | pro |

Reasoning levels in search are binary: standard id, or `*_thinking` id. No effort
knob. Only `pplx_pro` actually routes on this account; the rest are recorded and
answered by `turbo`, so do not advertise a specific model as guaranteed.

Modes that are free: `search` (`pplx_pro`), `research` (`pplx_alpha`), `study`
(`pplx_study`), `browser_agent` (`comet_browser_agent`). Model council
(`pplx_agentic_research`) requires the Max plan.

## Models: credit-only (Computer)

`mode: "asi"`. Every one is metered. Effort enum: `minimal`, `low`, `medium`,
`high`, `xhigh`, `max` (`maximum` is rejected with 400).

| Model | id | Reasoning levels | Credit note |
|---|---|---|---|
| Claude Opus 5.5 | `pplx_asi_opus` | minimal → max | normal; `pplx_asi_opus_fast` = increased |
| Claude Fable 5.2 | `pplx_asi_fable_5` | minimal → max | uses additional credits |
| Claude Sonnet 5.5 | `pplx_asi_sonnet` | minimal → max | uses fewer credits |
| Computer-1 | `pplx_asi_glm` | minimal → max | fewest credits |
| GLM 5.3 | `pplx_asi_glm_5_3` | minimal → max | fewest credits |
| GPT-6.2 Astra | `pplx_asi_gpt_6_2_astra` | minimal → max | no note |
| GPT-6.2 Sol | `pplx_asi_gpt_6_2_sol` | minimal → max | no note |
| Gemini 4 Carbon | `pplx_asi_gemini_4_carbon` | minimal → max | no note |
| Gemini 4 Neon | `pplx_asi_gemini_neon` | minimal → max | no note |
| Kimi K3 | `pplx_asi_kimi_k3` | minimal → max | no note |
| Grok 4.7 | `pplx_asi_grok` | minimal → max | no note |

Harness presets are the shortcut, and each expands to model + effort:
`light` → `pplx_asi_sonnet` at `medium`, `standard` → `pplx_asi_opus` at
`medium`, `high` → `pplx_asi_gpt_6_2_astra` at `medium`, `ultra` →
`pplx_asi_fable_5` at `high`.

Current account state: `is_out_of_credits: true`, balance negative, so every
`asi` call returns `status: BLOCKED`, `locked_reason: "insufficient_credits"`.
Do not retry; report it and offer the free path.

## Intelligence ranking, highest reasoning level

Source: the supplied ranking table, built on **AA index v5** and **LiveBench 2.0**
at each model's highest reasoning level. Use this list, not vendor claims: the
old scores floating around (Opus 5.5 "83.2") came from the deprecated v4 index.
AA v5 and LiveBench disagree by design, so read both columns.

| # | Model (highest level) | AA index v5 | LiveBench 2.0 | What changed, in short |
|---|---|---|---|---|
| 1 | Claude Fable 5.2 Max | 64.8 | 84.9 | +1. Anthropic's true flagship; beats Opus 5.5 across technical, coding, reasoning |
| 2 | GPT-6.2 Astra Max | 62.2 | 84.9 | +1. Clear #2 overall; leads hard math, science, research |
| 3 | Gemini 4 Neon Xhigh | 61.5 | 87.4 | +3. The sleeper hit; outperforms Opus 5.5 and GPT-6.2 Sol independently |
| 4 | Gemini 4 Carbon High | 60.1 | 83.3 | +3. Beats Opus 5.5 on AA, slower and less consistent than Neon |
| 5 | Claude Opus 5.5 Max | 59.1 | 83.4 | -4. The old #1; trails Fable 5.2, Astra and the top Gemini 4 tiers |
| 6 | GPT-6.2 Sol Max | 57.3 | 80.3 | -2. Strong everyday model, behind Opus 5.5 and the top Gemini 4 tiers |
| 7 | Claude Sonnet 5.5 Max | 54.7 | 76.8 | +1. Edges Gemini 4 Hydrogen on overall reasoning and terminal coding |
| 8 | Gemini 4 Hydrogen Xhigh | 54.1 | 77.0 | -3. Fast budget tier, nowhere near Neon or Carbon in deep reasoning |
| 9 | Kimi K3 Max / K3 Pro | 43.6 (47) | 65.0 (68.7) | +1. Beats Grok 4.7 and GLM 5.3 on independent reasoning and coding |
| 10 | Grok 4.7 Xhigh | 35.0 (46) v5.0 | 67.9 | -1. Good on legal and knowledge-work harnesses, weak on raw science and coding |
| 11 | GLM 5.3 Max | 32.0 | 60.7 (Flash) | Solid open weights, trails Kimi K3 and Grok 4.7 on composite reasoning |
| 12 | Nemotron 3.5 Super VL | 14.0 | 47.0 | Built for fast, cheap multimodal throughput, not frontier reasoning |
| 13 | Computer-1 | N/A | N/A | No verified frontier; treat as a budget executor |

Mapping this table onto the plugin:

| Ranking entry | Search ids (free) | Computer id (credits) |
|---|---|---|
| Claude Fable 5.2 Max | `claudefable52` / `claudefable52thinking` (Max plan) | `pplx_asi_fable_5` |
| GPT-6.2 Astra Max | `gpt6_2_astra` / `gpt6_2_astra_thinking` (Max plan) | `pplx_asi_gpt_6_2_astra` |
| Gemini 4 Neon Xhigh | `geminineon` / `geminineonthinking` | `pplx_asi_gemini_neon` |
| Gemini 4 Carbon High | `gemini4carbon` / `gemini4carbonthinking` | `pplx_asi_gemini_4_carbon` |
| Claude Opus 5.5 Max | `claude55opus` / `claude55opusthinking` (Max plan) | `pplx_asi_opus` (`pplx_asi_opus_fast` costs more) |
| GPT-6.2 Sol Max | `gpt6_2_sol` / `gpt6_2_sol_thinking` | `pplx_asi_gpt_6_2_sol` |
| Claude Sonnet 5.5 Max | `claude55sonnet` / `claude55sonnetthinking` | `pplx_asi_sonnet` |
| Gemini 4 Hydrogen Xhigh | `gemini4hydrogen` / `gemini4hydrogenthinking` | none; no Hydrogen Computer id exists |
| Kimi K3 Max / Pro | `kimik3thinking` | `pplx_asi_kimi_k3` |
| Grok 4.7 Xhigh | `grok47` / `grok47thinking` | `pplx_asi_grok` |
| GLM 5.3 Max | `glm_5_3_thinking` | `pplx_asi_glm_5_3` |
| Nemotron 3.5 Super VL | `nv_nemotron_3_5_super` | none |
| Computer-1 | none | `pplx_asi_glm` |

"For Xhigh/High/Max" in the ranking is the effort level to pass when the model
runs on Computer: `effort: "xhigh"`, `"high"`, `"max"`. On search the same choice
is the `*_thinking` id, there is no effort knob.

Practical rule: free search is the default, and inside it the best available
reasoning is Gemini 4 Neon/Carbon thinking ids. Name a frontier model only when
the user asks, knowing the server may resolve to `turbo`. Computer model and
effort choices only with explicit consent, and they fail closed while the
account is out of credits.

## Summoning agents

Two independent mechanisms. Use both deliberately.

**In-plugin workers** - the Perplexity side of a conversation:

```
worker_send { worker_id: "research-a", message: "Map the 2026 EU battery rules." }
worker_send { worker_id: "research-a", message: "Now list the fines per member state." }
worker_history { worker_id: "research-a" }
```

Each worker keeps its own transcript in `PLUGIN_DATA/workers.json`, capped at 20
turns and 12k characters of replayed context, so the second message really does
continue the first. One worker per subproblem; `worker_list` shows what exists.

**Vibe child agents** - a delegated session with its own context:

- `agents.spawn` with `config_name: "perplexity:delegate"` (check
  `agents.list_configs`) starts the plugin's delegate agent.
- `agents.send_message` continues that child later, keeping its context; this is
  the master→worker channel Vibe provides natively.
- The child's final reply returns to the master when its turn ends; interrupt it
  with `agents.interrupt` if a Perplexity call is stuck.

Division of labour: child agent when the task needs repo context or multiple
steps; `worker_send` when you only need Perplexity's answer with memory.

## Failure playbook

| Symptom | Cause | Fix |
|---|---|---|
| `session: could not attach` / `APP_NO_CDP` | app started without a debug port and auto-restart is disabled | unset `PERPLEXITY_NO_AUTORELAUNCH`, or call `relaunch` |
| first call after a fresh launch returns 404 | proxy not wired yet | the plugin retries; if it persists, `relaunch` |
| `status: BLOCKED`, `insufficient_credits` | Computer is out of credits | report the balance from `credits`; offer free path |
| `Please try again later.` | transient backend or plan quota | retry once, then report |
| `HTTP 401` from `raw` | endpoint needs a scope this build lacks (automations, connectors) | do not retry |
| answer cancelled: `ask` / `worker_send` ran past the host's tool budget (e.g. **60 s**) and returned `tool_timeout` | the request is not lost - Perplexity keeps answering and the thread completes server-side | list with `threads`, then `raw { method: "GET", path: "/rest/thread/<uuid>" }` and read the answer out of the entry's `text`; the uuid is the tail of the `search/<uuid>` URL. Do this before re-asking, and never re-ask a thinking model twice into the same budget |
| `HTTP 400` from `ask` with `mode: research` | deep research is not reachable through the proxy | say so; it needs the app UI |
| app UI shows a refill prompt | Computer only | `credits` proves it; search still free |

## Writing prompts for Perplexity

- Inline everything; it cannot read local files.
- State the question first, then paste material under a heading.
- Ask for citations-friendly output: "cite sources inline".
- For reviews: judge correctness, failure modes, rollback; forbid restating code.
- For agents: give the worker a role, a stopping condition, and the output shape.

## Evidence and sources

The ranking section is the operator-supplied table, scored with **AA index v5**
and **LiveBench 2.0** at each model's highest reasoning level; treat it as the
authority for ordering and ignore older v4 numbers quoted elsewhere. The
free/credit split, reasoning levels and harness presets come from the app's live
config (`/rest/models/config/v2`, `/rest/models/modes`) and were verified by
routing calls whose `routed model` echoed the request. Credit gating comes from
`/rest/billing/credits/balance` and `/rest/billing/asi-access-decision`. Re-run
`credits` and `models` before quoting any of it as current.
