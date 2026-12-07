---
name: ask
description: Decide when to delegate a question or research task to Perplexity, and how to shape the prompt and pick model and mode. Use when the task needs current web facts, many sources, or a second opinion from a hosted frontier model.
---

# Delegating to Perplexity

Perplexity is a web-grounded answerer with access to hosted frontier models. It
cannot read local files or edit code, so send it self-contained text.

## When to delegate

Good fits:

- facts that may have changed, where vendor docs or release notes matter
- comparisons across products, versions or approaches
- a second opinion on a design or a review, where you paste the material inline
- deep research that benefits from dozens of sources

Bad fits:

- anything needing repo context — read the files yourself first
- pure reasoning or refactoring tasks; Perplexity adds no leverage there
- tasks where one answer is not the point; use Vibe's own tools

## How to call it

`perplexity.ask` with:

- `query` — the whole question, self-contained, with the material inlined
- `mode` — `copilot` for Pro search, `concise` for a fast answer, `asi` for
  Computer
- `model` — search modes treat it as a preference and report the model that ran;
  `asi` uses it as the orchestrator model, routed exactly
- `effort` — `minimal`, `low`, `medium`, `high`, `xhigh`, `max`; applies to `asi`
- `harness` — `light`, `standard`, `high`, `ultra`; a Computer preset that
  overrides `model` and `effort`
- `allow_credits` — `asi` spends credits, so it is refused unless this is true
- `sources` — `["web"]` by default, or add `scholar`, `social`, `finance`

For long material, state the question first, then paste the material under a
clear heading. Perplexity reads top-down and answers the first clear question.

## Reading the result

The answer comes back as markdown with a numbered source list. Treat the sources
as evidence to check, not proof: cite the URL you actually used. If the answer
contains `[1]`-style markers, they map to the source list order in the tool
output.

## When the tool fails

`perplexity.session` reports whether the browser session is signed in. A `401`
or an answer of "Sign up and repeat your request" means the session is signed
out: run the `perplexity:setup` skill.
