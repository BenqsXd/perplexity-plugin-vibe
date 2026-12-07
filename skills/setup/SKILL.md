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
| `session: could not attach. The Perplexity app is running without a debugging port...` | app started normally | call `relaunch` |
| `app: not found` | app not installed where expected | install it, or set `PERPLEXITY_APP_EXE` |

`relaunch` kills and restarts the app with `--remote-debugging-port=9222`.
Anything typed and unsent in the app is lost, so call it only when asked or when
`session` says to.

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

## Privacy

The plugin never reads the app's cookies or storage. It evaluates `fetch` in the
app's own renderer, exactly where the app itself calls the API. The only new
local surface is the CDP port the plugin opens, which any local process could
also use; `relaunch` is the way to close and reopen it.
