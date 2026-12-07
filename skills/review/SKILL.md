---
name: review
description: Get an independent review of the current diff or of a design decision from a Perplexity-hosted model. Use for a second opinion before shipping, or to pressure-test an approach Vibe just took.
---

# Review through Perplexity

Perplexity cannot read the repository, so the material has to travel in the
prompt. Keep the request read-only: this is a review, not an implementation.

## Get the material

For a diff review:

```bash
git diff --stat
git diff -U10
```

Prefer `git diff` against the merge base for a branch: `git diff main...HEAD`.
Cap the diff: if it is over roughly 60k characters, review the changed hunks of
the files that matter and say which files were left out.

## Ask

Use `perplexity.ask` with `mode: "copilot"` and a review prompt shaped like:

```
You are reviewing a change before it ships. Judge correctness, failure modes,
data safety and rollback. Say plainly what is wrong and what you would do
instead. Do not restate the code.

<diff>
...
</diff>
```

For a design review, replace the diff with the decision, the constraints, and
the alternatives that were rejected, and ask what would break and what was
missed.

## Report

Bring back findings that are actionable in this repository, with file and line
where possible, and label which ones the code already handles. Do not paste the
whole Perplexity answer into the conversation: the value is the disagreement,
not the transcript.
