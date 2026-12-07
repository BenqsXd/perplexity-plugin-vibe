---
name: setup
description: Get the Perplexity desktop app into the state the plugin needs and prove the session works. Use on first install, when a tool reports the app is running without a debugging port, or when requests fail.
---

# Perplexity setup

The plugin has no API key. It drives the Perplexity desktop app, whose main
process attaches the account's credentials to every `/rest/*` call. Setup is
therefore about the app, not about tokens.

## Check the state

Call `session`. Three outcomes:

| Output | Meaning | Action |
|---|---|---|
| `session: working` | app attached, account answers | nothing |
| note that the plugin restarted the app | app was running without a debugging port | nothing; it healed itself |
| `PERPLEXITY_NO_AUTORELAUNCH=1 blocks the automatic restart` | opt-out is set | call `relaunch`, or unset the variable |
| `app: not found` | app not installed where expected | install it, or set `PERPLEXITY_APP_EXE` |

The plugin restarts the app with `--remote-debugging-port=9222` whenever it
finds it running without a port, because Electron ignores the flag on a second
launch. Unsent input in the app is lost by that restart, which the tool result
states. `PERPLEXITY_NO_AUTORELAUNCH=1` disables the automatic restart.

## What "working" means

`session` reports `threads: HTTP 200` and `models: HTTP 200`. Those are the
account's own endpoints, answered through the app's proxy; 200 means the app's
session is live and the plugin's fetches are authenticated.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `Perplexity app main window not found` | app minimised to tray with no window, or still starting | bring the app window up, retry; `relaunch` if it persists |
| `CDP connect failed` | port taken by another program | close whatever holds 9222, retry |
| `HTTP 401` / `Authentication required` | app signed out | sign in in the app window |
| `HTTP 403` with HTML | Cloudflare challenge on the app's proxy | open the app, load a thread, retry |
| `ask` returns "Please try again later." | plan limit or transient backend error | retry once; if it persists, the account hit a quota |
| app shows a refill-credits prompt | Computer is out of credits | run `credits`; search modes are unaffected by a credit shortfall |
| `locked_reason: "insufficient_credits"` | Computer has no credit balance | refill or wait for renewal, or use `mode: copilot` |

## Privacy

The plugin never reads the app's cookies or storage. It evaluates `fetch` in the
app's own renderer, exactly where the app itself calls the API. The only new
local surface is the CDP port the plugin opens, which any local process could
also use; `relaunch` is the way to close and reopen it.
