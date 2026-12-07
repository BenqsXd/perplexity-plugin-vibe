import { AppNotAttachable, resolveAppExecutable, cdpVersion, DEFAULT_PORT } from './app.mjs';
import { ask, creditsReport, httpRequest, models, relaunch, sessionReport, spaces, threads } from './api.mjs';
import { listWorkers, messageWorker, readWorker, resetWorker } from './worker.mjs';

const SOURCES = ['web', 'scholar', 'social', 'finance'];

function text(body) {
  return { content: [{ type: 'text', text: body }] };
}

function fail(message) {
  return { content: [{ type: 'text', text: message }], isError: true };
}

function formatAnswer(result) {
  const lines = [];
  const answer = String(result?.text || '').trim();
  if (result?.restartedApp) lines.push('(The Perplexity app was running without a debugging port, so the plugin restarted it. Unsent input in the app was lost.)');
  if (result?.status === 'BLOCKED') {
    const reason = result?.lockedReason ? ` (locked_reason: ${result.lockedReason})` : '';
    lines.push(`Routed to ${result?.model || 'unknown'}, but the app blocked execution${reason}.`);
  } else {
    lines.push(answer || '(no answer text returned)');
  }
  lines.push('');
  lines.push(`routed model: ${result?.model || 'unknown'} | mode: ${result?.searchMode || result?.mode || 'unknown'} | status: ${result?.status || 'unknown'}`);
  if (result?.threadSlug) lines.push(`thread: https://www.perplexity.ai/search/${result.threadSlug}`);
  if (result?.sources?.length) {
    lines.push('');
    lines.push('sources:');
    result.sources.slice(0, 25).forEach((source, index) => {
      lines.push(`${index + 1}. ${source.title}\n   ${source.url}`);
    });
    if (result.sources.length > 25) lines.push(`   ... ${result.sources.length - 25} more`);
  }
  if (result?.related?.length) {
    lines.push('');
    lines.push(`follow-ups: ${result.related.join(' | ')}`);
  }
  return lines.join('\n');
}

function attachFailure(error) {
  if (error instanceof AppNotAttachable || error?.code === 'APP_NO_CDP') {
    return 'The Perplexity app is running without a debugging port. Call relaunch to restart it; anything typed and unsent in the app is lost.';
  }
  return error?.message || String(error);
}

export const tools = [
  {
    name: 'ask',
    description: [
      'Ask Perplexity and return its web-grounded answer with citations.',
      'Runs through the Perplexity desktop app that is signed in to the account, so no API key and no API credits are used.',
      'Routing. mode copilot/concise (Pro search) honours model only for ids the account is entitled to; the server reports the resolved model as "model".',
      'mode asi (Computer) routes exactly: pass harness (light, standard, high, ultra) for a preset, or model plus effort (minimal, low, medium, high, xhigh, max).',
      'The routed model is echoed back; Computer execution can come back BLOCKED when the app wants approval.',
      'sources: subset of web, scholar, social, finance.',
    ].join(' '),
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'The question or task for Perplexity.' },
        model: { type: 'string', description: 'Model id from the models tool. Search modes treat it as a preference; asi mode uses it as the orchestrator model.' },
        mode: { type: 'string', enum: ['copilot', 'concise', 'asi'], description: 'copilot (Pro search, default), concise, or asi (Computer, exact routing).' },
        effort: { type: 'string', enum: ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'], description: 'Reasoning effort. Applies to mode asi; ignored elsewhere.' },
        harness: { type: 'string', enum: ['light', 'standard', 'high', 'ultra'], description: 'Computer harness preset (model plus effort). Overrides model and effort when set.' },
        allow_credits: { type: 'boolean', description: 'Required true for mode asi, which spends credits. Default false: asi is refused.' },
        sources: { type: 'array', items: { type: 'string', enum: SOURCES }, description: 'Search sources. Default ["web"].' },
        search_focus: { type: 'string', description: 'internet (default), academic, writing, math, social, finance.' },
        incognito: { type: 'boolean', description: 'Do not save the thread to history.' },
      },
      required: ['query'],
    },
    async handler(args, ctx) {
      try {
        const result = await ask({
          query: args.query,
          model: args.model || (args.mode === 'asi' ? 'pplx_asi' : 'turbo'),
          mode: args.mode || 'copilot',
          effort: args.effort,
          harness: args.harness,
          allowCredits: Boolean(args.allow_credits),
          sources: args.sources?.length ? args.sources : ['web'],
          searchFocus: args.search_focus || 'internet',
          incognito: Boolean(args.incognito),
          onProgress: (progress) => ctx?.progress(`${progress.chars || 0} chars, ${progress.status || 'working'}`),
        });
        if (result?.error) return fail(`Perplexity error: ${result.error}`);
        return text(formatAnswer(result));
      } catch (error) {
        return fail(attachFailure(error));
      }
    },
  },
  {
    name: 'models',
    description: 'List the models and query modes available to this Perplexity account.',
    inputSchema: { type: 'object', properties: {}, required: [] },
    async handler() {
      try {
        const config = await models();
        const entries = Object.entries(config?.models || {});
        const modesResult = await httpRequest('GET', '/rest/models/modes');
        const modes = modesResult.status === 200 ? (JSON.parse(modesResult.body).modes || []) : [];
        const lines = ['models:'];
        for (const [id, meta] of entries.sort((a, b) => String(a[1].provider).localeCompare(String(b[1].provider)))) {
          lines.push(`- ${id} — ${meta.label} (${meta.provider}, ${meta.mode})`);
        }
        if (modes.length) {
          lines.push('', 'modes:');
          for (const mode of modes) {
            const tier = mode.subscriptionTier ? ` [${mode.subscriptionTier}]` : '';
            lines.push(`- ${mode.id} — ${mode.label}${tier}: ${mode.description}`);
          }
        }
        if (config?.default_models) {
          lines.push('', 'defaults per mode:');
          for (const [mode, id] of Object.entries(config.default_models)) lines.push(`- ${mode}: ${id}`);
        }
        const harness = config?.computer_harness;
        if (harness?.modes) {
          lines.push('', `computer harness (default ${harness.default_mode}); pass harness to ask with mode asi:`);
          for (const [name, preset] of Object.entries(harness.modes)) {
            lines.push(`- ${name} — ${preset.label}: ${preset.orchestrator_model} at effort ${preset.orchestrator_effort}`);
          }
        }
        return text(lines.join('\n'));
      } catch (error) {
        return fail(attachFailure(error));
      }
    },
  },
  {
    name: 'session',
    description: 'Report whether the Perplexity app is attachable and whether its session answers as a signed-in account. Restarts the app itself when it was started without a debugging port.',
    inputSchema: { type: 'object', properties: {}, required: [] },
    async handler() {
      const exe = await resolveAppExecutable();
      const lines = [];
      lines.push(`app: ${exe || 'not found'}`);
      try {
        const report = await sessionReport();
        const version = await cdpVersion(DEFAULT_PORT);
        lines.push(`debugging port: ${version ? `${DEFAULT_PORT} open (${version.Browser})` : 'closed'}`);
        if (report.app?.restarted) lines.push('note: the app was running without a debugging port, so the plugin restarted it just now.');
        lines.push(`threads: HTTP ${report.threads.status}`);
        lines.push(`models: HTTP ${report.models.status}`);
        const balanceCents = Number(report.credits?.balance?.balance_cents);
        if (Number.isFinite(balanceCents)) {
          const outOfCredits = Boolean(report.credits?.access?.is_out_of_credits);
          lines.push(`credits: ${balanceCents.toFixed(2)} cents${outOfCredits ? ' (out of credits: Computer blocked, search unaffected)' : ''}`);
        }
        lines.push(`subscription: HTTP ${report.subscription.status} ${report.subscription.body.slice(0, 200)}`);
        if (report.threads.status === 200 && report.models.status === 200) {
          lines.push('', 'session: working. Requests run as the app\'s signed-in account.');
        } else if (report.threads.status === 0) {
          lines.push('', `session: failed. ${report.threads.body}`);
        }
      } catch (error) {
        lines.push(`session: could not attach. ${attachFailure(error)}`);
      }
      return text(lines.join('\n'));
    },
  },
  {
    name: 'threads',
    description: 'List recent Perplexity threads for this account.',
    inputSchema: { type: 'object', properties: { limit: { type: 'number', description: 'How many threads to list. Default 10.' } }, required: [] },
    async handler(args) {
      try {
        const list = await threads(args.limit || 10);
        if (!Array.isArray(list) || !list.length) return text('No saved threads.');
        return text(list.map((thread) => {
          const title = thread.title || thread.last_query || thread.first_query || '(untitled)';
          const slug = thread.slug || thread.last_query_slug || thread.thread_url_slug || '';
          return `- ${title}${slug ? `\n  https://www.perplexity.ai/search/${slug}` : ''}`;
        }).join('\n'));
      } catch (error) {
        return fail(attachFailure(error));
      }
    },
  },
  {
    name: 'spaces',
    description: 'List Perplexity Spaces visible to this account.',
    inputSchema: { type: 'object', properties: {}, required: [] },
    async handler() {
      try {
        const data = await spaces();
        const groups = Object.entries(data || {}).filter(([, value]) => Array.isArray(value) && value.length);
        if (!groups.length) return text('No spaces.');
        return text(groups.map(([group, items]) => [
          `${group}:`,
          ...items.map((space) => `- ${space.title || space.name || space.slug || 'untitled'}`),
        ].join('\n')).join('\n'));
      } catch (error) {
        return fail(attachFailure(error));
      }
    },
  },
  {
    name: 'computer_tasks',
    description: 'List Perplexity Computer (agentic browser) tasks on this account.',
    inputSchema: { type: 'object', properties: { limit: { type: 'number', description: 'How many to list. Default 10.' } }, required: [] },
    async handler(args) {
      try {
        const result = await httpRequest('POST', '/rest/thread/list_computer_tasks', { limit: args.limit || 10, offset: 0 });
        if (result.status !== 200) return fail(`computer tasks returned HTTP ${result.status}: ${String(result.body).slice(0, 200)}`);
        const list = JSON.parse(result.body);
        if (!Array.isArray(list) || !list.length) return text('No Computer tasks.');
        return text(list.map((task) => {
          const title = task.title || task.last_query || task.query_str || '(untitled)';
          const link = task.link || task.thread_url_slug || '';
          return `- ${title}${link ? `\n  ${link}` : ''}`;
        }).join('\n'));
      } catch (error) {
        return fail(attachFailure(error));
      }
    },
  },
  {
    name: 'files',
    description: 'List files attached to this Perplexity account, with download locations.',
    inputSchema: { type: 'object', properties: {}, required: [] },
    async handler() {
      try {
        const result = await httpRequest('GET', '/rest/assets/');
        if (result.status !== 200) return fail(`assets returned HTTP ${result.status}: ${String(result.body).slice(0, 200)}`);
        const assets = JSON.parse(result.body).assets || [];
        if (!assets.length) return text('No files.');
        return text(assets.map((asset) => {
          const name = asset.file_name || asset.name || asset.asset_id;
          return `- ${name}${asset.location ? `\n  ${asset.location}` : ''}`;
        }).join('\n'));
      } catch (error) {
        return fail(attachFailure(error));
      }
    },
  },
  {
    name: 'tasks',
    description: 'List Perplexity Tasks scheduled on this account.',
    inputSchema: { type: 'object', properties: {}, required: [] },
    async handler() {
      try {
        const result = await httpRequest('GET', '/rest/tasks/');
        if (result.status !== 200) return fail(`tasks returned HTTP ${result.status}: ${String(result.body).slice(0, 200)}`);
        const tasks = JSON.parse(result.body).tasks || [];
        if (!tasks.length) return text('No tasks.');
        return text(tasks.map((task) => `- ${task.title || task.name || task.id}${task.schedule ? ` (${task.schedule})` : ''}`).join('\n'));
      } catch (error) {
        return fail(attachFailure(error));
      }
    },
  },
  {
    name: 'worker_send',
    description: [
      'Message a named Perplexity worker and get its reply. The worker keeps a transcript in PLUGIN_DATA and replays it into each ask, so this is a real back-and-forth, not one-shot queries.',
      'Defaults: worker_id "main", mode copilot, model pplx_pro, no credits. Pass worker_id to run several workers in parallel.',
      'Computer routing (mode asi) needs allow_credits: true.',
    ].join(' '),
    inputSchema: {
      type: 'object',
      properties: {
        message: { type: 'string', description: 'What to tell the worker.' },
        worker_id: { type: 'string', description: 'Worker name. Default "main".' },
        mode: { type: 'string', enum: ['copilot', 'concise', 'asi'], description: 'Default copilot (free). asi spends credits.' },
        model: { type: 'string', description: 'Model id. Defaults to pplx_pro for search, pplx_asi for asi.' },
        effort: { type: 'string', enum: ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'], description: 'Reasoning effort for mode asi.' },
        harness: { type: 'string', enum: ['light', 'standard', 'high', 'ultra'], description: 'Computer harness preset for mode asi.' },
        allow_credits: { type: 'boolean', description: 'Required true for mode asi. Default false.' },
      },
      required: ['message'],
    },
    async handler(args, ctx) {
      try {
        const result = await messageWorker({
          message: args.message,
          workerId: args.worker_id,
          mode: args.mode || 'copilot',
          model: args.model,
          effort: args.effort,
          harness: args.harness,
          allowCredits: Boolean(args.allow_credits),
          onProgress: (progress) => ctx?.progress(`${progress.chars || 0} chars, ${progress.status || 'working'}`),
        });
        const lines = [];
        if (result.restartedApp) lines.push('(The Perplexity app had no debugging port, so the plugin restarted it. Unsent input in the app was lost.)');
        lines.push(result.text || '(no answer text returned)');
        lines.push('');
        lines.push(`worker: ${result.workerId} (turn ${result.turns}) | routed model: ${result.model} | status: ${result.status}`);
        if (result.lockedReason) lines.push(`locked_reason: ${result.lockedReason}`);
        if (result.threadSlug) lines.push(`thread: https://www.perplexity.ai/search/${result.threadSlug}`);
        if (result.sources?.length) {
          lines.push('', 'sources:');
          result.sources.slice(0, 12).forEach((source, index) => lines.push(`${index + 1}. ${source.title}\n   ${source.url}`));
        }
        return text(lines.join(String.fromCharCode(10)));
      } catch (error) {
        return fail(attachFailure(error));
      }
    },
  },
  {
    name: 'worker_history',
    description: 'Read the full transcript of a Perplexity worker.',
    inputSchema: {
      type: 'object',
      properties: { worker_id: { type: 'string', description: 'Worker name. Default "main".' } },
      required: [],
    },
    async handler(args) {
      try {
        return text(await readWorker(args.worker_id));
      } catch (error) {
        return fail(attachFailure(error));
      }
    },
  },
  {
    name: 'worker_list',
    description: 'List Perplexity workers and their turn counts.',
    inputSchema: { type: 'object', properties: {}, required: [] },
    async handler() {
      try {
        return text(listWorkers());
      } catch (error) {
        return fail(attachFailure(error));
      }
    },
  },
  {
    name: 'worker_reset',
    description: 'Forget a Perplexity worker transcript. The worker id becomes reusable from zero.',
    inputSchema: {
      type: 'object',
      properties: { worker_id: { type: 'string', description: 'Worker name. Default "main".' } },
      required: [],
    },
    async handler(args) {
      try {
        return text(await resetWorker(args.worker_id));
      } catch (error) {
        return fail(attachFailure(error));
      }
    },
  },
  {
    name: 'credits',
    description: 'Report credit balance, whether the account is out of credits, and what that blocks. Search modes spend no credits; Computer (mode asi) does.',
    inputSchema: { type: 'object', properties: {}, required: [] },
    async handler() {
      try {
        const { balance, access } = await creditsReport();
        const lines = [];
        if (balance?.error) {
          lines.push(`balance: unavailable (${balance.error})`);
        } else {
          const cents = Number(balance.balance_cents);
          lines.push(`balance: ${Number.isFinite(cents) ? cents.toFixed(4) : 'unknown'} credits (1 credit = 1 US cent)`);
          lines.push(`auto top-up: ${balance.auto_topup_enabled ? `on, ${balance.auto_topup_amount_cents} cents at ${balance.auto_topup_threshold_cents}` : 'off'}`);
          if (balance.renewal_date_ts) lines.push(`renewal: ${new Date(balance.renewal_date_ts * 1000).toISOString().slice(0, 10)}`);
          const grants = balance.credit_grants || [];
          lines.push(`grants: ${grants.length ? grants.map((g) => g.name || 'grant').join(', ') : 'none'}`);
        }
        if (access?.error) {
          lines.push(`access: unavailable (${access.error})`);
        } else {
          lines.push(`out of credits: ${access.is_out_of_credits ? 'yes' : 'no'} | out of budget: ${access.is_out_of_budget ? 'yes' : 'no'} | budget: ${access.budget_type}`);
          lines.push(`computer allowed by plan: ${access.can_use_computer ? 'yes' : 'no'} | top-up available: ${access.can_enable_topup ? 'yes' : 'no'}`);
          if (access.requires_explicit_resume_after_credit_refill) lines.push('after a refill the app needs an explicit resume; the plugin re-checks credits on the next call.');
          if (access.is_out_of_credits) {
            lines.push('', 'effect: mode asi refuses with locked_reason "insufficient_credits". If something else reports a limit, call this tool before assuming credits are the cause: search modes spend none.');
          }
        }
        return text(lines.join(String.fromCharCode(10)));
      } catch (error) {
        return fail(attachFailure(error));
      }
    },
  },
  {
    name: 'raw',
    description: [
      'Call any Perplexity REST endpoint through the app session. Escape hatch for features without a dedicated tool.',
      'Only paths starting with /rest/ or /api/ are allowed, and only GET or POST.',
      'Verified through the app proxy: threads, computer tasks, assets, tasks, spaces, models. Automations and connectors answer 401 there.',
      'Example: {method:"POST", path:"/rest/thread/list_ask_threads", body:{limit:5}}.',
    ].join(' '),
    inputSchema: {
      type: 'object',
      properties: {
        method: { type: 'string', description: 'GET or POST.' },
        path: { type: 'string', description: 'Path such as /rest/models/config/v2.' },
        body: { type: 'object', description: 'JSON body for POST.' },
      },
      required: ['method', 'path'],
    },
    async handler(args) {
      const method = String(args.method || 'GET').toUpperCase();
      if (!['GET', 'POST'].includes(method)) return fail('Only GET and POST are allowed.');
      const path = String(args.path || '');
      if (!/^\/(rest|api)\//.test(path)) return fail('Path must start with /rest/ or /api/.');
      try {
        const result = await httpRequest(method, path, args.body);
        return text(`HTTP ${result.status}\n${String(result.body).slice(0, 40000)}`);
      } catch (error) {
        return fail(attachFailure(error));
      }
    },
  },
  {
    name: 'relaunch',
    description: 'Restart the Perplexity app with a debugging port on demand. Tools already do this automatically; use it to recover a wedged app. Anything unsent in the app is lost.',
    inputSchema: { type: 'object', properties: {}, required: [] },
    async handler() {
      try {
        const info = await relaunch();
        return text(`Perplexity restarted with debugging port ${info.port} (${info.version.Browser}).`);
      } catch (error) {
        return fail(attachFailure(error));
      }
    },
  },
  {
    name: 'status',
    description: 'Report the Perplexity app path, debugging port state, and one round-trip through the app proxy.',
    inputSchema: { type: 'object', properties: {}, required: [] },
    async handler() {
      const exe = await resolveAppExecutable();
      const version = await cdpVersion(DEFAULT_PORT);
      const lines = [
        `app: ${exe || 'not found'}`,
        `port: ${DEFAULT_PORT} ${version ? 'open' : 'closed'}`,
      ];
      try {
        const result = await httpRequest('GET', '/rest/models/modes');
        lines.push(`round trip: HTTP ${result.status} (${String(result.body).length} bytes)`);
      } catch (error) {
        lines.push(`round trip: failed. ${attachFailure(error)}`);
      }
      return text(lines.join('\n'));
    },
  },
];

export function findTool(name) {
  return tools.find((tool) => tool.name === name);
}
