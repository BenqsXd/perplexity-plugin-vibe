// Perplexity surface, executed inside the desktop app's main window renderer.
// The app's main process proxies /rest/* to the API with the account's own
// credentials, so relative fetches are authenticated without any cookie work.

import { randomUUID } from 'node:crypto';
import { ensureApp, ensurePage, relaunchApp } from './app.mjs';
import { connect } from './cdp.mjs';

const TIMEZONE = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

const BLOCK_USE_CASES = [
  'answer_modes', 'media_items', 'inline_entity_cards', 'place_widgets', 'finance_widgets',
  'news_widgets', 'search_result_widgets', 'inline_images', 'inline_assets', 'placeholder_cards',
  'diff_blocks', 'entity_group_v2', 'refinement_filters', 'canvas_mode', 'maps_preview',
  'answer_tabs', 'preserve_latex', 'in_context_suggestions', 'pending_followups', 'inline_claims',
  'unified_assets', 'workflow_steps', 'workflow_widgets', 'navigation_results', 'background_agents',
];

export const EFFORTS = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
export const HARNESSES = ['light', 'standard', 'high', 'ultra'];
export const DEFAULT_ASI_MODEL = 'pplx_asi';
const DEFAULT_ASI_ORCHESTRATOR = 'pplx_asi_sonnet';

// Routing: search modes take `model` as model_preference (the server resolves it
// against the account's entitlements). Computer (mode "asi") takes a mode_config
// that names the orchestrator model and its effort, or a harness preset that
// expands to both. The wire shape is fixed; anything else is a 400 from the app.
function modeConfigFor({ mode, model, effort, harness }) {
  if (mode !== 'asi') return undefined;
  if (harness) return { version: 1, harness_mode: harness };
  const orchestrator = model && model !== DEFAULT_ASI_MODEL ? model : DEFAULT_ASI_ORCHESTRATOR;
  return { version: 1, orchestrator_model: orchestrator, orchestrator_effort: effort || 'medium' };
}

export function buildAskPayload({ query, model = 'turbo', mode = 'copilot', sources = ['web'], searchFocus = 'internet', attachments = [], incognito = false, effort, harness }) {
  const modeConfig = modeConfigFor({ mode, model, effort, harness });
  const resolvedModel = model || (mode === 'asi' ? DEFAULT_ASI_MODEL : 'turbo');
  return {
    params: {
      attachments,
      language: 'en-US',
      timezone: TIMEZONE,
      search_focus: searchFocus,
      sources,
      frontend_uuid: randomUUID(),
      mode,
      model_preference: resolvedModel,
      ...(modeConfig ? { mode_config: modeConfig } : {}),
      is_related_query: false,
      is_sponsored: false,
      frontend_context_uuid: randomUUID(),
      prompt_source: 'user',
      query_source: 'home',
      is_incognito: Boolean(incognito),
      time_from_first_type: 1500,
      local_search_enabled: false,
      use_schematized_api: true,
      send_back_text_in_streaming_api: false,
      supported_block_use_cases: BLOCK_USE_CASES,
      client_coordinates: null,
      mentions: [],
      dsl_query: query,
      skip_search_enabled: true,
      is_nav_suggestions_disabled: false,
      source: 'default',
      always_search_override: false,
      override_no_search: false,
      should_ask_for_mcp_tool_confirmation: true,
      supports_tool_approval_modal: true,
      force_enable_browser_agent: false,
      extended_context: false,
      version: '2.18',
      rum_session_id: randomUUID(),
    },
    query_str: query,
  };
}

function parseMaybeJson(text) {
  if (typeof text !== 'string') return text;
  let value = text;
  for (let i = 0; i < 2; i += 1) {
    if (typeof value !== 'string') break;
    try { value = JSON.parse(value); } catch { break; }
  }
  return value;
}

// Runs entirely inside one evaluate: the request, the SSE read and the state
// accumulation. No cross-evaluate job state, so an SPA navigation cannot lose
// the answer mid-stream.
export const DRIVER_SOURCE = String.raw`
globalThis.__pplx = (() => {
  function textFromBlocks(msg) {
    if (!msg || !Array.isArray(msg.blocks)) return '';
    for (const block of msg.blocks) {
      const md = block.markdown_block;
      if (md && Array.isArray(md.chunks) && md.chunks.length) return md.chunks.join('');
      if (md && typeof md.answer === 'string') return md.answer;
    }
    let out = '';
    for (const block of msg.blocks) {
      const steps = block.workflow_block && block.workflow_block.steps;
      if (!Array.isArray(steps)) continue;
      for (const step of steps) {
        for (const item of step.items || []) {
          const payload = item.payload || {};
          const text = payload.text_payload && payload.text_payload.text;
          if (text) out += text;
        }
      }
    }
    return out;
  }

  function sourcesFromBlocks(msg) {
    const seen = new Map();
    const push = (rows) => {
      for (const row of rows || []) {
        const url = row.url || row.link || row.source_url;
        if (!url || seen.has(url)) continue;
        seen.set(url, { title: row.title || row.name || url, url, snippet: row.snippet || row.description || '' });
      }
    };
    for (const block of (msg && msg.blocks) || []) {
      push(block.web_result_block && block.web_result_block.web_results);
      push(block.sources_mode_block && block.sources_mode_block.rows);
      push(block.sources_mode_block && block.sources_mode_block.web_results);
    }
    return [...seen.values()];
  }

  function apply(state, msg) {
    if (msg.error_code || msg.status === 'failed') {
      state.error = msg.text || msg.error_code || 'Perplexity reported a failed response';
      state.done = true;
      return;
    }
    state.status = msg.status || state.status;
    state.text = textFromBlocks(msg);
    state.sources = sourcesFromBlocks(msg);
    state.related = (msg.related_query_items || []).map((r) => r.text).filter(Boolean);
    state.model = msg.display_model || msg.user_selected_model || state.model;
    state.threadSlug = msg.thread_url_slug || state.threadSlug;
    state.backendUuid = msg.backend_uuid || state.backendUuid;
    state.lockedReason = msg.locked_reason || msg.lockedReason || state.lockedReason;
    state.mode = msg.mode || state.mode;
    state.searchMode = msg.search_mode || state.searchMode;
    if (msg.status === 'COMPLETED' || msg.final_sse_message === true) state.done = true;
  }

  return {
    async awaitAsk(body, timeoutMs) {
      const state = {
        done: false, error: null, status: 'PENDING', text: '', sources: [], related: [],
        model: null, threadSlug: null, backendUuid: null, mode: null, searchMode: null,
        lockedReason: null,
      };
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), Math.max(15000, timeoutMs));
      try {
        const res = await fetch('/rest/sse/perplexity_ask', {
          method: 'POST',
          credentials: 'include',
          headers: { 'content-type': 'application/json', accept: 'text/event-stream' },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        if (!res.ok || !res.body) {
          const text = await res.text().catch(() => '');
          state.error = 'HTTP ' + res.status + ' ' + text.slice(0, 400);
          return state;
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true }).replace(/\r/g, '');
          let index;
          while ((index = buffer.indexOf('\n\n')) >= 0) {
            const chunk = buffer.slice(0, index);
            buffer = buffer.slice(index + 2);
            for (const line of chunk.split('\n')) {
              const trimmed = line.trim();
              if (!trimmed.startsWith('data:')) continue;
              const raw = trimmed.slice(5).trim();
              if (!raw || raw === '{}') continue;
              let msg;
              try { msg = JSON.parse(raw); } catch { continue; }
              apply(state, msg);
            }
          }
        }
        if (!state.done && !state.error) {
          state.error = 'Stream ended before completion (last status ' + state.status + ')';
        }
      } catch (error) {
        state.error = (error && error.message) || String(error);
      } finally {
        clearTimeout(timer);
      }
      return state;
    },

    async raw(method, path, body) {
      const init = { method, credentials: 'include', headers: {} };
      if (body !== undefined && body !== null) {
        init.headers['content-type'] = 'application/json';
        init.body = JSON.stringify(body);
      }
      const res = await fetch(path, init);
      const text = await res.text();
      return { status: res.status, body: text.slice(0, 200000) };
    },
  };
})();
`;

async function openSession({ restart, port } = {}) {
  let app;
  try {
    app = await ensureApp({ restart, port });
  } catch (error) {
    // The app can be caught mid-shutdown: it looks running but is on its way out.
    // One explicit retry turns that race into a restart instead of a refusal.
    if (error?.code !== 'APP_NO_CDP' || process.env.PERPLEXITY_NO_AUTORELAUNCH === '1') throw error;
    await new Promise((r) => setTimeout(r, 1500));
    app = await ensureApp({ restart: true, port });
  }
  let lastError;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const page = await ensurePage(app.port);
      const cdp = await connect(page.wsUrl);
      await cdp.send('Runtime.evaluate', { expression: 'location.origin', returnByValue: true }, 10000);
      return { app, page, cdp };
    } catch (error) {
      lastError = error;
      await new Promise((r) => setTimeout(r, 900));
    }
  }
  throw lastError;
}

export async function pageSession(options = {}) {
  const { app, page, cdp } = await openSession(options);

  async function evaluate(expression, { awaitPromise = true, returnByValue = true, timeoutMs = 60000 } = {}) {
    const result = await cdp.send('Runtime.evaluate', {
      expression,
      awaitPromise,
      returnByValue,
      allowUnsafeEvalBlockedByCSP: true,
      userGesture: true,
    }, timeoutMs);
    if (result.exceptionDetails) {
      const description = result.exceptionDetails.exception?.description || result.exceptionDetails.text || 'page evaluation failed';
      throw new Error(description.split('\n')[0]);
    }
    return result.result?.value;
  }

  await evaluate(DRIVER_SOURCE, { awaitPromise: false, returnByValue: false });

  // The app's proxy is not ready the instant the window exists: a fresh launch
  // answers 404 until the main process has wired /rest. Warm it up before use.
  for (let attempt = 0; attempt < 20; attempt += 1) {
    try {
      const warm = await evaluate(`__pplx.raw('GET', '/rest/models/modes')`, { timeoutMs: 15000 });
      if (warm && warm.status === 200) break;
    } catch {
      // keep waiting
    }
    await new Promise((r) => setTimeout(r, 800));
  }

  return {
    app,
    page,
    evaluate,
    close: () => cdp.close(),
    raw: (method, path, body) => evaluate(`__pplx.raw(${JSON.stringify(method)}, ${JSON.stringify(path)}, ${JSON.stringify(body ?? null)})`, { timeoutMs: 120000 }),
  };
}

export async function ask({ onProgress, timeoutMs = 10 * 60 * 1000, allowCredits = false, ...args }) {
  if (args.mode === 'asi' && !allowCredits) {
    const target = args.harness ? `harness ${args.harness}` : (args.model || DEFAULT_ASI_MODEL);
    throw new Error(`Computer routing to ${target} needs credits (the app reports locked_reason "insufficient_credits" and spends them when it runs). Pass allow_credits: true to permit that, or use mode copilot.`);
  }
  const session = await pageSession();
  try {
    const payload = buildAskPayload(args);
    onProgress?.({ chars: 0, status: 'running' });
    const state = await session.evaluate(
      `__pplx.awaitAsk(${JSON.stringify(payload)}, ${Math.max(15000, timeoutMs - 5000)})`,
      { timeoutMs: timeoutMs + 20000 },
    );
    onProgress?.({ chars: String(state?.text || '').length, status: state?.status || 'done' });
    return { ...state, restartedApp: Boolean(session.app?.restarted) };
  } finally {
    session.close();
  }
}

export async function rawRequest(method, path, body) {
  const session = await pageSession();
  try { return await session.raw(method, path, body); } finally { session.close(); }
}

export async function httpRequest(method, path, body) {
  return rawRequest(method, path, body);
}

export async function models() {
  const result = await rawRequest('GET', '/rest/models/config/v2');
  if (result.status !== 200) throw new Error(`models endpoint returned HTTP ${result.status}`);
  return parseMaybeJson(result.body);
}

export async function spaces() {
  const result = await rawRequest('GET', '/rest/spaces/');
  if (result.status !== 200) throw new Error(`spaces endpoint returned HTTP ${result.status}`);
  return parseMaybeJson(result.body);
}

export async function threads(limit = 10) {
  const result = await rawRequest('POST', '/rest/thread/list_ask_threads', { limit, offset: 0 });
  if (result.status !== 200) throw new Error(`thread list returned HTTP ${result.status}: ${String(result.body).slice(0, 200)}`);
  return parseMaybeJson(result.body);
}

export async function creditsReport() {
  const session = await pageSession();
  try {
    const read = async (path) => {
      try {
        const result = await session.raw('GET', path, null);
        return result.status === 200 ? parseMaybeJson(result.body) : { error: `HTTP ${result.status}`, body: String(result.body).slice(0, 200) };
      } catch (error) {
        return { error: error.message };
      }
    };
    const balance = await read('/rest/billing/credits/balance');
    const access = await read('/rest/billing/asi-access-decision');
    return { balance, access };
  } finally {
    session.close();
  }
}

export async function sessionReport() {
  const session = await pageSession();
  try {
    const probe = async (method, path, body) => {
      try {
        const result = await session.raw(method, path, body);
        return { status: result.status, body: String(result.body || '').slice(0, 2000) };
      } catch (error) {
        return { status: 0, body: error.message };
      }
    };
    const threadsProbe = await probe('POST', '/rest/thread/list_ask_threads', { limit: 1, offset: 0 });
    const modelsProbe = await probe('GET', '/rest/models/config/v2');
    const subscriptionProbe = await probe('GET', '/rest/user/pplx-subscription');
    const balanceProbe = await probe('GET', '/rest/billing/credits/balance');
    const accessProbe = await probe('GET', '/rest/billing/asi-access-decision');
    return {
      threads: threadsProbe,
      models: modelsProbe,
      subscription: subscriptionProbe,
      credits: {
        balance: balanceProbe.status === 200 ? parseMaybeJson(balanceProbe.body) : { error: `HTTP ${balanceProbe.status}` },
        access: accessProbe.status === 200 ? parseMaybeJson(accessProbe.body) : { error: `HTTP ${accessProbe.status}` },
      },
      app: {
        port: session.app?.port,
        restarted: Boolean(session.app?.restarted),
        reused: Boolean(session.app?.reused),
        browser: session.app?.version?.Browser,
      },
    };
  } finally {
    session.close();
  }
}

export async function relaunch() {
  return relaunchApp();
}
