#!/usr/bin/env node
// MCP stdio server: newline-delimited JSON-RPC 2.0 on stdin/stdout, logs on stderr.

import { createInterface } from 'node:readline';
import { findTool, tools } from './tools.mjs';

const PROTOCOL_VERSION = '2025-06-18';
const SERVER_INFO = { name: 'perplexity', version: '0.1.0' };

let progressToken = null;

function log(...args) {
  process.stderr.write(`[perplexity] ${args.join(' ')}\n`);
}

function send(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function result(id, value) {
  send({ jsonrpc: '2.0', id, result: value });
}

function error(id, code, message, data) {
  send({ jsonrpc: '2.0', id, error: { code, message, ...(data ? { data } : {}) } });
}

async function handleToolCall(id, params) {
  const name = params?.name;
  const tool = findTool(name);
  if (!tool) return error(id, -32602, `Unknown tool: ${name}`);

  const args = params?.arguments || {};
  let steps = 0;
  const ctx = {
    progress(message) {
      if (progressToken === null) return;
      steps += 1;
      send({ jsonrpc: '2.0', method: 'notifications/progress', params: { progressToken, progress: steps, message } });
    },
  };

  try {
    const value = await tool.handler(args, ctx);
    return result(id, value);
  } catch (err) {
    log(`tool ${name} failed: ${err.message}`);
    return result(id, { content: [{ type: 'text', text: `${name} failed: ${err.message}` }], isError: true });
  }
}

async function handle(message) {
  const { id, method, params } = message;
  if (method === 'initialize') {
    const requested = params?.protocolVersion;
    return result(id, {
      protocolVersion: requested || PROTOCOL_VERSION,
      capabilities: { tools: { listChanged: false } },
      serverInfo: SERVER_INFO,
    });
  }
  if (method === 'notifications/initialized' || method === 'notifications/cancelled') return undefined;
  if (method === 'ping') return result(id, {});
  if (method === 'tools/list') {
    return result(id, {
      tools: tools.map((tool) => ({
        name: tool.name,
        description: tool.description,
        inputSchema: tool.inputSchema,
      })),
    });
  }
  if (method === 'tools/call') {
    progressToken = params?._meta?.progressToken ?? null;
    try {
      return await handleToolCall(id, params);
    } finally {
      progressToken = null;
    }
  }
  if (id === undefined) return undefined;
  return error(id, -32601, `Method not found: ${method}`);
}

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });

let inflight = 0;
let closed = false;

function maybeExit() {
  if (closed && inflight === 0) process.exit(0);
}

rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let message;
  try {
    message = JSON.parse(trimmed);
  } catch (err) {
    log(`bad JSON from client: ${err.message}`);
    return;
  }
  inflight += 1;
  handle(message)
    .catch((err) => {
      log(`unhandled: ${err.stack || err.message}`);
      if (message?.id !== undefined) error(message.id, -32603, err.message);
    })
    .finally(() => {
      inflight -= 1;
      maybeExit();
    });
});

rl.on('close', () => {
  closed = true;
  setTimeout(() => process.exit(0), 30000).unref();
  maybeExit();
});

log('server ready');
