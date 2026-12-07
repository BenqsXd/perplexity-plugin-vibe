// Persistent Perplexity workers. The master session messages a worker by id;
// each turn replays a bounded transcript into the next ask, because the app's
// follow-up path keeps the thread but does not carry prior context.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ask } from './api.mjs';

const DATA_DIR = process.env.PLUGIN_DATA || join(process.env.USERPROFILE || process.env.HOME || '.', '.vibe', 'perplexity-plugin');
const STORE = join(DATA_DIR, 'workers.json');
const DEFAULT_WORKER = 'main';
const MAX_TURNS = 20;
const MAX_CONTEXT_CHARS = 12000;

// One lock per worker id: concurrent tool calls must not read-modify-write the
// same transcript, and a read must see every write that started before it.
const chains = new Map();

function withLock(id, fn) {
  const key = id || DEFAULT_WORKER;
  const previous = chains.get(key) || Promise.resolve();
  const run = previous.then(fn, fn);
  chains.set(key, run.then(() => undefined, () => undefined));
  return run;
}

function loadStore() {
  try {
    if (!existsSync(STORE)) return { workers: {} };
    const parsed = JSON.parse(readFileSync(STORE, 'utf8'));
    return parsed && typeof parsed === 'object' && parsed.workers ? parsed : { workers: {} };
  } catch {
    return { workers: {} };
  }
}

function saveStore(store) {
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(STORE, JSON.stringify(store, null, 2));
}

function workerOf(store, id) {
  const key = id || DEFAULT_WORKER;
  if (!store.workers[key]) store.workers[key] = { id: key, createdAt: new Date().toISOString(), turns: [] };
  return store.workers[key];
}

function transcript(turns) {
  const kept = [];
  let budget = MAX_CONTEXT_CHARS;
  for (let i = turns.length - 1; i >= 0; i -= 1) {
    const turn = turns[i];
    const block = `${turn.role === 'user' ? 'Operator' : 'Perplexity'}: ${turn.text}`;
    if (block.length > budget) break;
    budget -= block.length;
    kept.unshift(block);
  }
  return kept.join('\n\n');
}

function formatHistory(worker) {
  if (!worker?.turns?.length) return `worker ${DEFAULT_WORKER}: no turns yet`;
  return [
    `worker: ${worker.id} (${worker.turns.length} turns, created ${worker.createdAt})`,
    '',
    ...worker.turns.map((turn, index) => `${index + 1}. ${turn.role === 'user' ? 'operator' : 'perplexity'} [${turn.at}]\n${turn.text}`),
  ].join('\n');
}

export function listWorkers() {
  const store = loadStore();
  const workers = Object.values(store.workers);
  if (!workers.length) return `no workers yet; message one with worker_send (default worker id "${DEFAULT_WORKER}")`;
  return workers.map((worker) => `- ${worker.id}: ${worker.turns.length} turns, last ${worker.updatedAt || worker.createdAt}`).join('\n');
}

export async function readWorker(id) {
  const key = id || DEFAULT_WORKER;
  await withLock(key, () => undefined);
  const store = loadStore();
  return formatHistory(store.workers[key]);
}

export async function resetWorker(id) {
  const key = id || DEFAULT_WORKER;
  return withLock(key, () => {
    const store = loadStore();
    delete store.workers[key];
    saveStore(store);
    return `worker ${key} reset`;
  });
}

export function messageWorker(args) {
  return withLock(args.workerId, () => runTurn(args));
}

async function runTurn({ message, workerId, mode = 'copilot', model, effort, harness, allowCredits = false, timeoutMs = 10 * 60 * 1000, onProgress }) {
  const store = loadStore();
  const worker = workerOf(store, workerId);
  const prior = transcript(worker.turns);
  const prompt = prior
    ? `You are continuing a working session with an operator. Prior exchange:\n\n${prior}\n\nOperator's new message:\n${message}`
    : message;

  const result = await ask({ query: prompt, mode, model: model || (mode === 'asi' ? 'pplx_asi' : 'pplx_pro'), effort, harness, allowCredits, timeoutMs, onProgress });

  const now = new Date().toISOString();
  worker.turns.push({ role: 'user', text: message, at: now });
  if (result?.text) worker.turns.push({ role: 'assistant', text: result.text, at: now, model: result.model, status: result.status });
  worker.turns = worker.turns.slice(-MAX_TURNS);
  worker.updatedAt = now;
  saveStore(store);

  return {
    workerId: worker.id,
    turns: worker.turns.length,
    status: result?.status,
    model: result?.model,
    lockedReason: result?.lockedReason || null,
    error: result?.error || null,
    text: result?.text || '',
    sources: result?.sources || [],
    related: result?.related || [],
    threadSlug: result?.threadSlug || null,
    restartedApp: Boolean(result?.restartedApp),
  };
}
