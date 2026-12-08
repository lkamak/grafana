#!/usr/bin/env node
// Persistent Playwright session for the isolated Grafana verification instance.
// One daemon owns the browser. Each CLI call sends one command over a socket
// so cookies and the current page survive between commands.

import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../../../..');
const skillRoot = path.resolve(here, '..');
const stateDir = process.env.VERIFY_STATE_DIR || path.join(skillRoot, 'run');
const envFile = path.join(stateDir, 'instance.env');
const sockPath = path.join(stateDir, 'browser.sock');
const pidFile = path.join(stateDir, 'browser.pid');
const profileDir = path.join(stateDir, 'browser-profile');
const logFile = path.join(stateDir, 'browser.log');

// Cursor's sandbox points Playwright at an empty browser cache. The browsers
// installed for this repo live in the default cache (~/Library/Caches/ms-playwright).
if ((process.env.PLAYWRIGHT_BROWSERS_PATH || '').includes('cursor-sandbox-cache')) {
  delete process.env.PLAYWRIGHT_BROWSERS_PATH;
}

const require = createRequire(path.join(repoRoot, 'package.json'));
const { chromium } = require('playwright');

function readEnv(file) {
  const out = {};
  if (!fs.existsSync(file)) {
    return out;
  }
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (match) {
      out[match[1]] = match[2];
    }
  }
  return out;
}

function pidAlive(pid) {
  if (!pid) {
    return false;
  }
  try {
    process.kill(Number(pid), 0);
    return true;
  } catch {
    return false;
  }
}

function parseArgs(argv) {
  const positional = [];
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) {
        opts[key] = true;
      } else {
        opts[key] = next;
        i++;
      }
    } else {
      positional.push(arg);
    }
  }
  return { positional, opts };
}

function locator(page, opts) {
  if (opts.testid) {
    return page.getByTestId(opts.testid);
  }
  if (opts.role) {
    return page.getByRole(opts.role, { name: opts.name, exact: true });
  }
  throw new Error('pass --testid or both --role and --name');
}

function resolveOutPath(value) {
  return path.isAbsolute(value) ? value : path.resolve(repoRoot, value);
}

async function runCommand(page, baseUrl, msg) {
  const opts = msg.opts || {};
  const actionTimeout = 20000;
  page.setDefaultTimeout(actionTimeout);

  if (msg.cmd === 'goto') {
    const target = msg.path.startsWith('http') ? msg.path : `${baseUrl}${msg.path}`;
    await page.goto(target, { waitUntil: 'domcontentloaded' });
    return { url: page.url() };
  }

  if (msg.cmd === 'fill') {
    await locator(page, opts).fill(String(opts.value ?? ''));
    return { url: page.url() };
  }

  if (msg.cmd === 'click') {
    await locator(page, opts).click();
    return { url: page.url() };
  }

  if (msg.cmd === 'press') {
    await page.keyboard.press(String(opts.key));
    return { url: page.url() };
  }

  if (msg.cmd === 'wait') {
    await locator(page, opts).waitFor({ state: 'visible' });
    return { url: page.url() };
  }

  if (msg.cmd === 'screenshot') {
    const out = resolveOutPath(String(opts.path));
    fs.mkdirSync(path.dirname(out), { recursive: true });
    await page.screenshot({ path: out, fullPage: true });
    return { url: page.url(), path: out };
  }

  if (msg.cmd === 'snapshot') {
    const out = resolveOutPath(String(opts.path));
    fs.mkdirSync(path.dirname(out), { recursive: true });
    const body = await page.locator('body').ariaSnapshot();
    fs.writeFileSync(out, body);
    return { url: page.url(), path: out };
  }

  if (msg.cmd === 'url') {
    const url = page.url();
    if (opts.contains && !url.includes(String(opts.contains))) {
      throw new Error(`url ${url} does not contain ${opts.contains}`);
    }
    return { url };
  }

  if (msg.cmd === 'text') {
    const text = opts.testid || opts.role ? await locator(page, opts).innerText() : await page.locator('body').innerText();
    if (opts.contains && !text.includes(String(opts.contains))) {
      throw new Error(`text does not contain ${opts.contains}`);
    }
    return { url: page.url(), text };
  }

  if (msg.cmd === 'api') {
    const target = msg.path.startsWith('http') ? msg.path : `${baseUrl}${msg.path}`;
    const response = await page.request.fetch(target, { method: msg.method || 'GET' });
    const body = await response.text();
    if (response.status() >= 400) {
      throw new Error(`HTTP ${response.status()} ${msg.method || 'GET'} ${msg.path}\n${body.slice(0, 500)}`);
    }
    if (opts.contains && !body.includes(String(opts.contains))) {
      throw new Error(`response does not contain ${opts.contains}\n${body.slice(0, 500)}`);
    }
    return { url: page.url(), status: response.status(), body };
  }

  if (msg.cmd === 'stop') {
    return { stopping: true };
  }

  throw new Error(`unknown command ${msg.cmd}`);
}

async function serve() {
  fs.mkdirSync(stateDir, { recursive: true });
  const env = readEnv(envFile);
  if (!env.URL) {
    throw new Error(`missing URL in ${envFile}. Launch the instance first.`);
  }
  if (fs.existsSync(sockPath)) {
    fs.unlinkSync(sockPath);
  }

  const context = await chromium.launchPersistentContext(profileDir, {
    headless: true,
    viewport: { width: 1280, height: 800 },
  });
  const page = context.pages()[0] || (await context.newPage());
  fs.writeFileSync(pidFile, String(process.pid));

  const server = net.createServer((socket) => {
    let buffer = '';
    socket.on('data', (chunk) => {
      buffer += chunk.toString();
      let newline;
      while ((newline = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        handleLine(socket, line).catch((error) => {
          socket.write(`${JSON.stringify({ ok: false, error: String(error && error.message ? error.message : error) })}\n`);
        });
      }
    });
  });

  async function handleLine(socket, line) {
    if (!line.trim()) {
      return;
    }
    const msg = JSON.parse(line);
    const result = await runCommand(page, env.URL.replace(/\/$/, ''), msg);
    socket.write(`${JSON.stringify({ ok: true, ...result })}\n`);
    if (msg.cmd === 'stop') {
      server.close();
      await context.close();
      if (fs.existsSync(sockPath)) {
        fs.unlinkSync(sockPath);
      }
      if (fs.existsSync(pidFile)) {
        fs.unlinkSync(pidFile);
      }
      process.exit(0);
    }
  }

  await new Promise((resolve, reject) => {
    server.listen(sockPath, () => resolve());
    server.on('error', reject);
  });
}

function send(payload) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(sockPath);
    let buffer = '';
    socket.on('error', reject);
    socket.on('data', (chunk) => {
      buffer += chunk.toString();
      const newline = buffer.indexOf('\n');
      if (newline !== -1) {
        socket.end();
        const response = JSON.parse(buffer.slice(0, newline));
        if (!response.ok) {
          reject(new Error(response.error || 'browser command failed'));
          return;
        }
        resolve(response);
      }
    });
    socket.on('connect', () => {
      socket.write(`${JSON.stringify(payload)}\n`);
    });
  });
}

async function ensureDaemon() {
  fs.mkdirSync(stateDir, { recursive: true });
  if (fs.existsSync(sockPath)) {
    try {
      await send({ cmd: 'url' });
      return;
    } catch {
      if (fs.existsSync(pidFile)) {
        const pid = Number(fs.readFileSync(pidFile, 'utf8').trim());
        if (!pidAlive(pid) && fs.existsSync(sockPath)) {
          fs.unlinkSync(sockPath);
        }
      }
    }
  }

  const logFd = fs.openSync(logFile, 'a');
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), 'daemon'], {
    detached: true,
    stdio: ['ignore', logFd, logFd],
    cwd: repoRoot,
    env: process.env,
  });
  child.unref();

  const deadline = Date.now() + 20000;
  let lastError;
  while (Date.now() < deadline) {
    if (fs.existsSync(sockPath)) {
      try {
        await send({ cmd: 'url' });
        return;
      } catch (error) {
        lastError = error;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`browser daemon did not start. See ${logFile}. ${lastError ? lastError.message : ''}`);
}

function usage() {
  console.error(`usage:
  node .cursor/skills/verify-grafana/scripts/browser.mjs goto <path>
  node .cursor/skills/verify-grafana/scripts/browser.mjs fill --testid <id> --value <text>
  node .cursor/skills/verify-grafana/scripts/browser.mjs fill --role <role> --name <name> --value <text>
  node .cursor/skills/verify-grafana/scripts/browser.mjs click --testid <id>
  node .cursor/skills/verify-grafana/scripts/browser.mjs click --role <role> --name <name>
  node .cursor/skills/verify-grafana/scripts/browser.mjs wait --testid <id>
  node .cursor/skills/verify-grafana/scripts/browser.mjs wait --role <role> --name <name>
  node .cursor/skills/verify-grafana/scripts/browser.mjs press --key <key>
  node .cursor/skills/verify-grafana/scripts/browser.mjs screenshot --path <file>
  node .cursor/skills/verify-grafana/scripts/browser.mjs snapshot --path <file>
  node .cursor/skills/verify-grafana/scripts/browser.mjs url [--contains <text>]
  node .cursor/skills/verify-grafana/scripts/browser.mjs text [--testid <id>] [--contains <text>]
  node .cursor/skills/verify-grafana/scripts/browser.mjs api <METHOD> <path> [--contains <text>]
  node .cursor/skills/verify-grafana/scripts/browser.mjs stop`);
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv[0] === 'daemon') {
    await serve();
    return;
  }
  if (argv.length === 0 || argv[0] === '--help') {
    usage();
    process.exit(argv.length === 0 ? 1 : 0);
  }

  const { positional, opts } = parseArgs(argv);
  const cmd = positional[0];
  if (cmd === 'stop' && !fs.existsSync(sockPath)) {
    return;
  }
  await ensureDaemon();

  const payload = { cmd, opts };
  if (cmd === 'goto' || cmd === 'api') {
    payload.path = positional[cmd === 'api' ? 2 : 1];
    if (!payload.path) {
      throw new Error(`${cmd} requires a path`);
    }
  }
  if (cmd === 'api') {
    payload.method = (positional[1] || 'GET').toUpperCase();
  }

  const result = await send(payload);
  if (result.body !== undefined) {
    process.stdout.write(result.body.endsWith('\n') ? result.body : `${result.body}\n`);
  } else if (result.text !== undefined) {
    process.stdout.write(`${result.text}\n`);
  } else if (result.path) {
    process.stdout.write(`${result.path}\n`);
  } else if (result.url) {
    process.stdout.write(`${result.url}\n`);
  }
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
