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

Composite of public numbers found on 2026-12-07. Where no public measurement
exists the order is an estimate and is marked. Treat this as a routing hint, not
fact.

| # | Model (highest level) | Evidence | Confidence |
|---|---|---|---|
| 1 | Claude Opus 5.5 Thinking | 83.2 max effort (zerx), AMR 86.5 #1, SWE-Bench Verified 81.4% | measured |
| 2 | Claude Fable 5.2 Thinking | 83.0 for Fable 5 max effort; Terminal-Bench 4.0 67.6%; leads several coding/reasoning boards | measured |
| 3 | GPT-6.2 Astra Thinking | OpenAI index +1.7 over GPT-6 Astra; Terminal-Bench-Science 0.1 77.1% (GPT-6 Astra itself: 82.2 max, GPQA 96%) | partly measured |
| 4 | GPT-6.2 Sol Thinking | within 1 point of Astra on coding, cheaper | partly measured |
| 5 | Gemini 4 Hydrogen Thinking | provider benchmark suite published, no extracted numbers | estimated |
| 6 | Gemini 4 Neon Thinking | GPQA Diamond 96.3% xHigh | measured (one benchmark) |
| 7 | Gemini 4 Carbon Thinking | no public numbers | estimated |
| 8 | Claude Sonnet 5.5 Thinking | no public numbers; below Opus 5.5 | estimated |
| 9 | Grok 4.7 xHigh | benchmarks 59, win rate 39 on firewirks | measured (weak board) |
| 10 | Kimi K3 Thinking | highest open-weights GPQA 93.5% | measured |
| 11 | GLM 5.3 Thinking | BenchAlign 63.2/100, #42 of 219 | measured |
| 12 | Nemotron 3.5 Super VL Thinking | no public numbers | estimated |
| 13 | Computer-1 (`pplx_asi_glm`) | no public numbers, budget tier | estimated |

Practical rule: for hard work ask for `mode: "copilot"` free, and only name a
frontier model when the user insists, knowing the server may resolve to `turbo`.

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
| `HTTP 400` from `ask` with `mode: research` | deep research is not reachable through the proxy | say so; it needs the app UI |
| app UI shows a refill prompt | Computer only | `credits` proves it; search still free |

## Writing prompts for Perplexity

- Inline everything; it cannot read local files.
- State the question first, then paste material under a heading.
- Ask for citations-friendly output: "cite sources inline".
- For reviews: judge correctness, failure modes, rollback; forbid restating code.
- For agents: give the worker a role, a stopping condition, and the output shape.

## Evidence and sources

Benchmark figures came from public pages read on 2026-12-07:
`aimodelrankings.org` (AMR, SWE-Bench), `zerx.dev/en/benchmarks` (max-effort
scores), `llmbenchmark.ai` (Gemini 4 Neon GPQA Diamond 96.3%), `benchlm.ai`
(GLM-5.3 63.2/100, #42 of 219), `llmlearner.com` and `datacamp.com` (Fable 5.2,
GPT-6.2 Astra/Sol). Re-check before quoting numbers as current.
