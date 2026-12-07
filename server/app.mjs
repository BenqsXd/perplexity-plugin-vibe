// Owns the Perplexity desktop app: ensures it runs with a debugging port, then
// finds the main window target whose renderer proxies /rest/* with the account's
// own credentials.

import { execFile } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export const DEFAULT_PORT = 9222;
const WINDOWS_APPS = 'C:/Program Files/WindowsApps';
const APP_PREFIX = 'PerplexityAI.PerplexityApp_';
export const MAIN_URL = 'http://perplexity.localhost/';

export class AppNotAttachable extends Error {
  constructor() {
    super('The Perplexity app is running without a debugging port and PERPLEXITY_NO_AUTORELAUNCH=1 blocks the automatic restart. Call relaunch, or unset that variable, to let the plugin restart it. Anything typed and unsent in the app is lost.');
    this.code = 'APP_NO_CDP';
  }
}

function versionKey(name) {
  const match = name.match(/_(\d+(?:\.\d+)+)_/);
  return match ? match[1].split('.').map(Number) : [];
}

function compareVersions(a, b) {
  const va = versionKey(a);
  const vb = versionKey(b);
  for (let i = 0; i < Math.max(va.length, vb.length); i += 1) {
    const d = (va[i] || 0) - (vb[i] || 0);
    if (d) return d;
  }
  return 0;
}

let cachedExe = null;

async function exeFromPowerShell() {
  try {
    const { stdout } = await execFileAsync('powershell', ['-NoProfile', '-Command',
      '(Get-AppxPackage PerplexityAI.PerplexityApp).InstallLocation']);
    const location = stdout.trim().split(String.fromCharCode(10)).pop().trim();
    if (!location) return null;
    const exe = join(location, 'app', 'Perplexity.exe');
    return existsSync(exe) ? exe : null;
  } catch {
    return null;
  }
}

export async function resolveAppExecutable() {
  if (cachedExe) return cachedExe;
  cachedExe = appExecutable() || await exeFromPowerShell();
  return cachedExe;
}

export function appExecutable() {
  if (process.env.PERPLEXITY_APP_EXE && existsSync(process.env.PERPLEXITY_APP_EXE)) {
    return process.env.PERPLEXITY_APP_EXE;
  }
  try {
    const candidates = readdirSync(WINDOWS_APPS)
      .filter((entry) => entry.startsWith(APP_PREFIX) && entry.includes('_x64__'))
      .sort(compareVersions)
      .reverse();
    for (const entry of candidates) {
      const exe = join(WINDOWS_APPS, entry, 'app', 'Perplexity.exe');
      if (existsSync(exe)) return exe;
    }
  } catch {
    // fall through
  }
  return null;
}

export async function cdpVersion(port) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(2000) });
    if (!res.ok) return null;
    return res.json();
  } catch {
    return null;
  }
}

async function appProcesses() {
  try {
    const { stdout } = await execFileAsync('tasklist', ['/FI', 'IMAGENAME eq Perplexity.exe', '/FO', 'CSV', '/NH']);
    return stdout.split('\n').map((line) => line.trim()).filter((line) => line.startsWith('"Perplexity.exe"')).length;
  } catch {
    return 0;
  }
}

async function waitForPort(port, timeoutMs = 90000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const version = await cdpVersion(port);
    if (version) return version;
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Perplexity app did not open a debugging port on ${port}`);
}

export async function launch({ port = DEFAULT_PORT } = {}) {
  const exe = await resolveAppExecutable();
  if (!exe) throw new Error('Perplexity desktop app not found. Install it from the Microsoft Store, or set PERPLEXITY_APP_EXE.');
  const argList = [`--remote-debugging-port=${port}`];
  const command = `Start-Process -FilePath '${exe.replace(/'/g, "''")}' -ArgumentList '${argList.join(' ')}'`;
  await execFileAsync('powershell', ['-NoProfile', '-Command', command]).catch(() => {});
  return { exe, port, version: await waitForPort(port) };
}

export async function relaunchApp({ port = DEFAULT_PORT } = {}) {
  try { await execFileAsync('taskkill', ['/IM', 'Perplexity.exe', '/F']); } catch {}
  await new Promise((r) => setTimeout(r, 3000));
  return launch({ port });
}

// The app is normally started by the user without a debugging port, and Electron
// ignores the flag on a second launch. So when it is running but unattachable,
// restart it ourselves. PERPLEXITY_NO_AUTORELAUNCH=1 turns that into an error
// instead, for people who would rather lose nothing typed in the app.
export async function ensureApp({ port = DEFAULT_PORT, restart } = {}) {
  const version = await cdpVersion(port);
  if (version) return { port, version, reused: true, restarted: false };

  const running = await appProcesses();
  const autoRestart = restart ?? process.env.PERPLEXITY_NO_AUTORELAUNCH !== '1';
  if (running && !autoRestart) throw new AppNotAttachable();
  if (running) {
    try { await execFileAsync('taskkill', ['/IM', 'Perplexity.exe', '/F']); } catch {}
    await new Promise((r) => setTimeout(r, 3000));
  }

  const launched = await launch({ port });
  return { ...launched, reused: false, restarted: Boolean(running) };
}

export async function listTargets(port) {
  const res = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`CDP target list failed: HTTP ${res.status}`);
  return res.json();
}

export async function ensurePage(port, attempts = 6) {
  for (let i = 0; i < attempts; i += 1) {
    const targets = await listTargets(port);
    const pages = targets.filter((t) => t.type === 'page' && t.url.startsWith('http://perplexity.localhost'));
    const main = pages.find((t) => t.url === MAIN_URL)
      || pages.find((t) => /^http:\/\/perplexity\.localhost\/(search|computer|spaces|collections)/.test(t.url))
      || pages[0];
    if (main) return { targetId: main.id, wsUrl: main.webSocketDebuggerUrl, url: main.url };
    await new Promise((r) => setTimeout(r, 800));
  }
  throw new Error('Perplexity app main window not found. Bring the app to the foreground and retry.');
}
