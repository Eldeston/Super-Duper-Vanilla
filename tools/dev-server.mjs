#!/usr/bin/env node
/**
 * Super Duper Vanilla (and any Iris shaderpack) — Live Verification & Watch Server
 *
 * Actively watches shaders/, .docs/, DOCUMENTATION.md, CONTRIBUTION.md, and tools/pack.config.json,
 * re-verifies every change automatically in <100ms, prints live status to the terminal, and serves
 * an offline live-updating dashboard via HTTP + Server-Sent Events (SSE).
 *
 * Usage:
 *   node tools/dev-server.mjs
 *   node tools/dev-server.mjs --port 4747
 *   node tools/dev-server.mjs --no-docs
 *   node tools/dev-server.mjs --no-http
 *   node tools/dev-server.mjs --once
 */

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { parseArgs } from './lib/pack-config.mjs';
import { runValidation } from './validate-pack.mjs';

const { flags } = parseArgs(process.argv.slice(2));

if (flags.help || flags.h) {
    console.log(`Usage:
  node tools/dev-server.mjs [options]

Options:
  --port <N>         HTTP dashboard port (default: 4747)
  --host <addr>      Bind address (default: 127.0.0.1)
  --no-http          Terminal-only live watch mode (no HTTP server)
  --no-docs          Skip .docs/ and SVG checks for faster shader-only scans
  --debounce <ms>    Debounce window for rapid file saves (default: 200)
  --once             Run one verification scan and exit`);
    process.exit(0);
}

const ROOT = process.cwd();
const PORT = Number(flags.port || 4747);
const HOST = String(flags.host || '127.0.0.1');
const NO_HTTP = Boolean(flags['no-http']);
const DEBOUNCE_MS = Math.max(50, Number(flags.debounce || 200));
const ONCE = Boolean(flags.once);

let skipDocs = Boolean(flags['no-docs']);
let scanCounter = 0;
let latestState = null;
const history = [];
const sseClients = new Set();

// Detect optional external GLSL compiler on PATH (non-fatal if absent)
function detectGlslCompiler() {
    for (const bin of ['glslangValidator', 'glslc']) {
        try {
            execFileSync(bin, ['--version'], { stdio: 'ignore', timeout: 1500 });
            return bin;
        } catch {
            // not installed
        }
    }
    return null;
}
const detectedCompiler = detectGlslCompiler();

function formatTime(iso) {
    const d = new Date(iso);
    return d.toTimeString().slice(0, 8);
}

function executeScan(triggerFiles = ['startup']) {
    scanCounter++;
    let report;
    try {
        report = runValidation({ rootDir: ROOT, skipDocs, silent: true });
    } catch (e) {
        report = {
            timestamp: new Date().toISOString(),
            durationMs: 0,
            ok: false,
            errorCount: 1,
            warningCount: 0,
            sections: [{
                id: 'fatal',
                title: 'Validator Runtime Error',
                summary: String(e?.message || e),
                status: 'fail',
                errors: [{ message: String(e?.stack || e), file: null, line: null }],
                warnings: [],
            }],
        };
    }

    const entry = {
        scanId: scanCounter,
        timestamp: report.timestamp,
        durationMs: report.durationMs,
        ok: report.ok,
        errorCount: report.errorCount,
        warningCount: report.warningCount,
        triggers: triggerFiles.slice(0, 8),
        extraTriggerCount: Math.max(0, triggerFiles.length - 8),
    };
    history.unshift(entry);
    if (history.length > 25) history.pop();

    latestState = {
        scanId: scanCounter,
        rootDir: ROOT,
        skipDocs,
        detectedCompiler,
        triggers: entry.triggers,
        extraTriggerCount: entry.extraTriggerCount,
        report,
        history,
    };

    // Compact live terminal output
    const badge = report.ok
        ? (report.warningCount > 0 ? '\x1b[33mPASS (WARN)\x1b[0m' : '\x1b[32mPASS\x1b[0m')
        : '\x1b[31mFAIL\x1b[0m';
    const trigStr = entry.triggers.join(', ') + (entry.extraTriggerCount > 0 ? ` (+${entry.extraTriggerCount} more)` : '');
    console.log(`[${formatTime(report.timestamp)}] #${scanCounter} ${badge} | ${report.errorCount} err, ${report.warningCount} warn | ${report.durationMs}ms | ${trigStr}`);
    if (!report.ok) {
        for (const sec of report.sections) {
            for (const e of sec.errors) {
                console.error(`  \x1b[31m[ERROR]\x1b[0m ${e.message}`);
            }
        }
    }

    // Broadcast to connected SSE dashboard clients
    const payload = `event: scan\ndata: ${JSON.stringify(latestState)}\n\n`;
    for (const res of sseClients) {
        try {
            res.write(payload);
        } catch {
            sseClients.delete(res);
        }
    }
    return latestState;
}

if (ONCE) {
    const state = executeScan(['--once']);
    process.exit(state.report.ok ? 0 : 1);
}

// Debounced file watcher
const pendingChanges = new Set();
let debounceTimer = null;

function scheduleScan(relPath) {
    if (relPath) pendingChanges.add(relPath.replace(/\\/g, '/'));
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
        const changed = [...pendingChanges];
        pendingChanges.clear();
        debounceTimer = null;
        executeScan(changed.length > 0 ? changed : ['fs-change']);
    }, DEBOUNCE_MS);
}

const watchers = [];
function watchTarget(relTarget) {
    const full = path.join(ROOT, relTarget);
    if (!fs.existsSync(full)) return;
    const isDir = fs.statSync(full).isDirectory();
    try {
        const w = fs.watch(full, { recursive: isDir }, (eventType, fileName) => {
            if (fileName && /(^|[\\/])(\.git|node_modules|build)([\\/]|$)/.test(fileName)) return;
            const changedRel = isDir && fileName ? path.join(relTarget, String(fileName)) : relTarget;
            scheduleScan(changedRel);
        });
        watchers.push(w);
    } catch {
        // Fallback for non-recursive fs.watch platforms (Linux): watch subdirectories
        if (isDir) {
            const stack = [full];
            while (stack.length > 0) {
                const cur = stack.pop();
                try {
                    const w = fs.watch(cur, (_, fileName) => {
                        const changedRel = path.relative(ROOT, fileName ? path.join(cur, String(fileName)) : cur);
                        scheduleScan(changedRel);
                    });
                    watchers.push(w);
                    for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
                        if (entry.isDirectory()) stack.push(path.join(cur, entry.name));
                    }
                } catch {
                    // ignore transient dir races
                }
            }
        }
    }
}

watchTarget('shaders');
watchTarget('.docs');
watchTarget('DOCUMENTATION.md');
watchTarget('CONTRIBUTION.md');
watchTarget('tools/pack.config.json');

// Initial scan helper
if (NO_HTTP) {
    executeScan(['startup']);
    console.log('\nTerminal watch mode active (Ctrl+C to stop)\n');
}

// Embedded offline adaptive light/dark dashboard HTML
function renderDashboardHtml() {
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>SDV Live Verification Server</title>
<style>
  :root {
    --bg: #f6f8fa; --surface: #ffffff; --border: #d0d7de; --text: #1f2328; --muted: #59636e;
    --pass: #1a7f37; --pass-bg: #dafbe1; --warn: #9a6700; --warn-bg: #fff8c5;
    --fail: #cf222e; --fail-bg: #ffebe9; --accent: #0969da;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #0d1117; --surface: #161b22; --border: #30363d; --text: #e6edf3; --muted: #8b949e;
      --pass: #3fb950; --pass-bg: #12261e; --warn: #d29922; --warn-bg: #2b2111;
      --fail: #f85149; --fail-bg: #2d1619; --accent: #58a6ff;
    }
  }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; background: var(--bg); color: var(--text); line-height: 1.45; }
  header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 20px; background: var(--surface); border-bottom: 1px solid var(--border); position: sticky; top: 0; z-index: 10; }
  h1 { margin: 0; font-size: 1.1rem; display: flex; align-items: center; gap: 10px; }
  .pill { display: inline-flex; align-items: center; gap: 6px; padding: 3px 10px; border-radius: 999px; font-weight: 700; font-size: 0.78rem; letter-spacing: 0.03em; }
  .pill.pass { background: var(--pass-bg); color: var(--pass); }
  .pill.warn { background: var(--warn-bg); color: var(--warn); }
  .pill.fail { background: var(--fail-bg); color: var(--fail); }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: currentColor; }
  .controls { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  button, input[type="search"] { background: var(--bg); color: var(--text); border: 1px solid var(--border); border-radius: 6px; padding: 6px 11px; font-size: 0.85rem; }
  button { cursor: pointer; font-weight: 600; }
  button:hover { border-color: var(--accent); color: var(--accent); }
  button.active { background: var(--accent); color: #fff; border-color: var(--accent); }
  main { max-width: 1200px; margin: 18px auto; padding: 0 18px 32px; display: grid; grid-template-columns: 1fr 310px; gap: 16px; }
  @media (max-width: 900px) { main { grid-template-columns: 1fr; } }
  .card { background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 14px 16px; margin-bottom: 12px; }
  .sec-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
  .sec-title { font-weight: 700; font-size: 0.95rem; }
  .sec-sum { font-size: 0.84rem; color: var(--muted); margin-top: 4px; }
  .issues { list-style: none; padding: 0; margin: 10px 0 0; display: flex; flex-direction: column; gap: 6px; }
  .issue { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 0.8rem; padding: 6px 9px; border-radius: 6px; word-break: break-word; }
  .issue.err { background: var(--fail-bg); color: var(--fail); }
  .issue.warn { background: var(--warn-bg); color: var(--warn); }
  .meta { font-size: 0.8rem; color: var(--muted); display: flex; flex-wrap: wrap; gap: 14px; }
  .hist-item { border-top: 1px solid var(--border); padding: 8px 0; font-size: 0.8rem; }
  .hist-item:first-child { border-top: 0; padding-top: 0; }
  .mono { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; }
</style>
</head>
<body>
<header>
  <div>
    <h1>
      <span>SDV Verification Server</span>
      <span id="statusPill" class="pill pass"><span class="dot"></span><span>CONNECTING</span></span>
    </h1>
    <div id="metaLine" class="meta">Waiting for scan...</div>
  </div>
  <div class="controls">
    <input id="searchBox" type="search" placeholder="Filter issues or files...">
    <button class="filterBtn active" data-filter="all">All</button>
    <button class="filterBtn" data-filter="errors">Errors</button>
    <button class="filterBtn" data-filter="warnings">Warnings</button>
    <button id="toggleDocsBtn">Docs: ON</button>
    <button id="rescanBtn">Re-scan Now</button>
  </div>
</header>
<main>
  <section id="sectionsCol"></section>
  <aside>
    <div class="card">
      <div class="sec-title" style="margin-bottom:8px">Live Scan History</div>
      <div id="historyCol"></div>
    </div>
  </aside>
</main>
<script>
let state = null;
let filterMode = 'all';
let searchTerm = '';

function esc(s) {
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

function render() {
  if (!state || !state.report) return;
  const r = state.report;
  const pill = document.getElementById('statusPill');
  const cls = !r.ok ? 'fail' : (r.warningCount > 0 ? 'warn' : 'pass');
  const label = !r.ok ? 'FAIL' : (r.warningCount > 0 ? 'PASS (WARNINGS)' : 'PASS');
  pill.className = 'pill ' + cls;
  pill.innerHTML = '<span class="dot"></span><span>' + label + '</span>';

  const trig = (state.triggers || []).join(', ') + (state.extraTriggerCount ? ' (+' + state.extraTriggerCount + ' more)' : '');
  document.getElementById('metaLine').innerHTML =
    '<span>Scan #' + state.scanId + '</span>' +
    '<span>' + r.errorCount + ' error(s), ' + r.warningCount + ' warning(s)</span>' +
    '<span>' + r.durationMs + 'ms</span>' +
    '<span>Trigger: <span class="mono">' + esc(trig) + '</span></span>' +
    '<span>External GLSL compiler: ' + esc(state.detectedCompiler || 'none (using built-in checks)') + '</span>';

  document.getElementById('toggleDocsBtn').textContent = 'Docs: ' + (state.skipDocs ? 'OFF' : 'ON');

  const q = searchTerm.trim().toLowerCase();
  const secHtml = r.sections.map((sec) => {
    const errs = (filterMode === 'warnings' ? [] : sec.errors).filter((i) => !q || i.message.toLowerCase().includes(q));
    const warns = (filterMode === 'errors' ? [] : sec.warnings).filter((i) => !q || i.message.toLowerCase().includes(q));
    const pillCls = sec.status;
    const pillTxt = sec.status === 'fail'
      ? sec.errors.length + ' error(s)'
      : (sec.status === 'warn' ? sec.warnings.length + ' warn(s)' : 'OK');
    const items = [
      ...errs.map((i) => '<li class="issue err">[ERROR] ' + esc(i.message) + '</li>'),
      ...warns.map((i) => '<li class="issue warn">[WARN]  ' + esc(i.message) + '</li>'),
    ].join('');
    return '<div class="card">' +
      '<div class="sec-head"><span class="sec-title">' + esc(sec.title) + '</span><span class="pill ' + pillCls + '">' + pillTxt + '</span></div>' +
      '<div class="sec-sum">' + esc(sec.summary) + '</div>' +
      (items ? '<ul class="issues">' + items + '</ul>' : '') +
      '</div>';
  }).join('');
  document.getElementById('sectionsCol').innerHTML = secHtml;

  const histHtml = (state.history || []).map((h) => {
    const c = !h.ok ? 'fail' : (h.warningCount > 0 ? 'warn' : 'pass');
    const t = new Date(h.timestamp).toLocaleTimeString();
    return '<div class="hist-item">' +
      '<div style="display:flex;justify-content:space-between;align-items:center">' +
        '<span>#' + h.scanId + ' &middot; ' + t + ' (' + h.durationMs + 'ms)</span>' +
        '<span class="pill ' + c + '">' + h.errorCount + 'E / ' + h.warningCount + 'W</span>' +
      '</div>' +
      '<div class="mono" style="color:var(--muted);margin-top:3px;word-break:break-all">' +
        esc(h.triggers.join(', ') + (h.extraTriggerCount ? ' (+' + h.extraTriggerCount + ')' : '')) +
      '</div>' +
    '</div>';
  }).join('');
  document.getElementById('historyCol').innerHTML = histHtml;
}

document.querySelectorAll('.filterBtn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.filterBtn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    filterMode = btn.dataset.filter;
    render();
  });
});
document.getElementById('searchBox').addEventListener('input', (e) => {
  searchTerm = e.target.value;
  render();
});
document.getElementById('rescanBtn').addEventListener('click', () => fetch('/api/scan', { method: 'POST' }));
document.getElementById('toggleDocsBtn').addEventListener('click', () => fetch('/api/toggle-docs', { method: 'POST' }));

const es = new EventSource('/events');
es.addEventListener('scan', (ev) => { state = JSON.parse(ev.data); render(); });
es.onerror = () => {
  const pill = document.getElementById('statusPill');
  pill.className = 'pill warn';
  pill.innerHTML = '<span class="dot"></span><span>RECONNECTING</span>';
};
fetch('/api/status').then((r) => r.json()).then((d) => { state = d; render(); });
</script>
</body>
</html>`;
}

let server = null;
if (!NO_HTTP) {
    server = http.createServer((req, res) => {
        const url = new URL(req.url || '/', `http://${HOST}:${PORT}`);
        if (url.pathname === '/' && req.method === 'GET') {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(renderDashboardHtml());
            return;
        }
        if (url.pathname === '/api/status' && req.method === 'GET') {
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
            res.end(JSON.stringify(latestState || { scanning: true }));
            return;
        }
        if (url.pathname === '/api/scan' && req.method === 'POST') {
            const next = executeScan(['manual-rescan']);
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify(next));
            return;
        }
        if (url.pathname === '/api/toggle-docs' && req.method === 'POST') {
            skipDocs = !skipDocs;
            const next = executeScan([skipDocs ? 'docs-disabled' : 'docs-enabled']);
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify(next));
            return;
        }
        if (url.pathname === '/events' && req.method === 'GET') {
            res.writeHead(200, {
                'Content-Type': 'text/event-stream',
                'Cache-Control': 'no-cache',
                Connection: 'keep-alive',
            });
            if (latestState) {
                res.write(`event: scan\ndata: ${JSON.stringify(latestState)}\n\n`);
            }
            sseClients.add(res);
            req.on('close', () => sseClients.delete(res));
            return;
        }
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Not found');
    });

    server.listen(PORT, HOST, () => {
        console.log(`Live verification server running at http://${HOST}:${PORT}`);
        console.log(`Watching shaders/, .docs/, DOCUMENTATION.md, CONTRIBUTION.md, tools/pack.config.json (Ctrl+C to stop)\n`);
        setImmediate(() => executeScan(['startup']));
    });
}

function shutdown() {
    for (const w of watchers) {
        try { w.close(); } catch { /* ignore */ }
    }
    for (const res of sseClients) {
        try { res.end(); } catch { /* ignore */ }
    }
    if (server) server.close(() => process.exit(0));
    else process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);