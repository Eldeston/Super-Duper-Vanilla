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
import { execFile, execFileSync } from 'node:child_process';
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

const ALLOWED_TOOLS = new Set([
    'validate-pack.mjs',
    'shift-programs.mjs',
    'create-program.mjs',
    'sync-worlds.mjs',
    'shift-ids.mjs',
    'sync-dim-options.mjs',
    'sync-lang.mjs',
    'package-release.mjs',
]);

function readJsonBody(req, maxBytes = 32768) {
    return new Promise((resolve, reject) => {
        let data = '';
        req.on('data', (chunk) => {
            data += chunk;
            if (data.length > maxBytes) {
                reject(new Error('Request body too large'));
                req.destroy();
            }
        });
        req.on('end', () => {
            try {
                resolve(data ? JSON.parse(data) : {});
            } catch {
                reject(new Error('Invalid JSON body'));
            }
        });
        req.on('error', reject);
    });
}

function formatCmdDisplay(tool, args) {
    const q = (s) => (/[\s"]/.test(s) ? `"${s.replace(/"/g, '\\"')}"` : s);
    return `node tools/${tool}${args.length ? ' ' + args.map(q).join(' ') : ''}`;
}

function runToolScript(tool, rawArgs) {
    return new Promise((resolve, reject) => {
        if (!ALLOWED_TOOLS.has(tool)) {
            reject(new Error(`Tool not allowed: ${tool}`));
            return;
        }
        const args = Array.isArray(rawArgs) ? rawArgs.map((a) => String(a)) : [];
        if (args.length > 40 || args.some((a) => a.length > 400)) {
            reject(new Error('Invalid argument list'));
            return;
        }
        const scriptPath = path.join(ROOT, 'tools', tool);
        if (!fs.existsSync(scriptPath)) {
            reject(new Error(`Script not found: tools/${tool}`));
            return;
        }
        const started = Date.now();
        const command = formatCmdDisplay(tool, args);
        execFile(process.execPath, [scriptPath, ...args], { cwd: ROOT, timeout: 30000, maxBuffer: 2 * 1024 * 1024 }, (err, stdout, stderr) => {
            const durationMs = Date.now() - started;
            const exitCode = err ? (typeof err.code === 'number' ? err.code : 1) : 0;
            const statusTxt = exitCode === 0 ? '\x1b[32mOK\x1b[0m' : `\x1b[31mEXIT ${exitCode}\x1b[0m`;
            console.log(`[${formatTime(new Date().toISOString())}] [TOOL] ${statusTxt} (${durationMs}ms) $ ${command}`);
            resolve({ ok: exitCode === 0, exitCode, durationMs, command, stdout: stdout || '', stderr: stderr || '' });
        });
    });
}

// ============================================================================
// Localization Studio Backend Helpers (shaders/lang/*.lang)
// ============================================================================
function parseLangSimple(filePath) {
    const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
    const eol = raw.includes('\r\n') ? '\r\n' : '\n';
    const lines = raw.split(/\r?\n/);
    let format = null;
    const entries = new Map();
    for (let i = 0; i < lines.length; i++) {
        const vm = lines[i].match(/^\s*##\s*Language\s+format\s+(v[\d.]+)/i);
        if (vm && !format) format = vm[1];
        const km = lines[i].match(/^([ \t]*)([A-Za-z0-9_.-]+)\s*=(.*)$/);
        if (km) entries.set(km[2], { indent: km[1], value: km[3].replace(/^ /, ''), line: i + 1 });
    }
    return { eol, lines, format, entries };
}

function checkColorTags(key, enVal, trVal) {
    if (!key.endsWith('.comment')) return { ok: true, expected: [], error: null };
    const enOpens = (enVal.match(/§[0-9a-f]/gi) || []).map((c) => c.toLowerCase());
    const trOpens = (trVal.match(/§[0-9a-f]/gi) || []).map((c) => c.toLowerCase());
    const trResets = (trVal.match(/§r/gi) || []).length;
    if (trOpens.length !== trResets) {
        return { ok: false, expected: enOpens, error: `Unbalanced § tags (${trOpens.length} color vs ${trResets} §r)` };
    }
    const a = [...enOpens].sort().join(',');
    const b = [...trOpens].sort().join(',');
    if (a !== b) {
        return { ok: false, expected: enOpens, error: `Expected [${a || 'none'}], found [${b || 'none'}]` };
    }
    return { ok: true, expected: enOpens, error: null };
}

function getLangList() {
    const langDir = path.join(ROOT, 'shaders', 'lang');
    const srcPath = path.join(langDir, 'en_US.lang');
    if (!fs.existsSync(srcPath)) return { sourceFormat: null, totalKeys: 0, locales: [] };
    const src = parseLangSimple(srcPath);
    const locales = fs.readdirSync(langDir)
        .filter((f) => f.endsWith('.lang') && f !== 'en_US.lang')
        .map((f) => f.replace(/\.lang$/i, ''))
        .sort()
        .map((loc) => {
            const p = parseLangSimple(path.join(langDir, `${loc}.lang`));
            let present = 0;
            let colorErrors = 0;
            for (const [k, se] of src.entries) {
                const te = p.entries.get(k);
                if (!te) continue;
                present++;
                if (!checkColorTags(k, se.value, te.value).ok) colorErrors++;
            }
            const total = src.entries.size;
            return {
                locale: loc,
                format: p.format || '(none)',
                present,
                total,
                missing: total - present,
                pct: total ? Number(((present / total) * 100).toFixed(1)) : 100,
                colorErrors,
            };
        });
    return { sourceFormat: src.format, totalKeys: src.entries.size, locales };
}

function getLangEntries(locale) {
    if (!/^[a-z]{2,3}_[A-Za-z0-9]{2,4}$/.test(locale) || locale === 'en_US') {
        throw new Error(`Invalid target locale: ${locale}`);
    }
    const langDir = path.join(ROOT, 'shaders', 'lang');
    const src = parseLangSimple(path.join(langDir, 'en_US.lang'));
    const targetPath = path.join(langDir, `${locale}.lang`);
    const target = fs.existsSync(targetPath) ? parseLangSimple(targetPath) : { format: null, entries: new Map() };

    const entries = [];
    let present = 0;
    let colorErrors = 0;
    for (const [key, se] of src.entries) {
        const te = target.entries.get(key);
        const value = te ? te.value : '';
        let status = 'missing';
        let colorError = null;
        const expectedColors = key.endsWith('.comment') ? (se.value.match(/§[0-9a-f]/gi) || []) : [];
        if (te) {
            present++;
            const cc = checkColorTags(key, se.value, value);
            if (!cc.ok) {
                status = 'color';
                colorError = cc.error;
                colorErrors++;
            } else if (value === se.value && /[A-Za-z]{3,}/.test(se.value)) {
                status = 'same';
            } else {
                status = 'ok';
            }
        }
        entries.push({ key, en: se.value, value, status, colorError, expectedColors });
    }
    return {
        locale,
        exists: fs.existsSync(targetPath),
        format: target.format || '(none)',
        sourceFormat: src.format || 'v1.0.0',
        total: src.entries.size,
        present,
        missing: src.entries.size - present,
        colorErrors,
        entries,
    };
}

function saveLangUpdates(body) {
    const locale = String(body.locale || '').replace(/\.lang$/i, '');
    if (!/^[a-z]{2,3}_[A-Za-z0-9]{2,4}$/.test(locale) || locale === 'en_US') {
        throw new Error(`Invalid target locale "${locale}" (use ll_CC like es_ES, fr_FR, zh_CN; cannot edit en_US here).`);
    }
    const updates = body.updates && typeof body.updates === 'object' ? body.updates : {};
    const langDir = path.join(ROOT, 'shaders', 'lang');
    const src = parseLangSimple(path.join(langDir, 'en_US.lang'));
    const targetPath = path.join(langDir, `${locale}.lang`);
    const target = fs.existsSync(targetPath) ? parseLangSimple(targetPath) : { format: src.format, entries: new Map() };

    const merged = new Map();
    for (const [k, v] of target.entries) merged.set(k, v.value);
    let savedCount = 0;
    for (const [k, v] of Object.entries(updates)) {
        if (!src.entries.has(k)) continue;
        const cleanVal = String(v).replace(/[\r\n]+/g, ' ').trim();
        if (cleanVal === '') {
            merged.delete(k);
        } else {
            merged.set(k, cleanVal);
        }
        savedCount++;
    }

    const remainingMissing = [...src.entries.keys()].filter((k) => !merged.has(k)).length;
    const shouldBump = Boolean(body.bumpVersion) || remainingMissing === 0;
    const finalVer = shouldBump ? (src.format || 'v1.0.0') : (target.format || src.format || 'v1.0.0');

    const outLines = [];
    let verWritten = false;
    for (const line of src.lines) {
        if (!verWritten && /^\s*##\s*Language\s+format\s+v[\d.]+/i.test(line)) {
            outLines.push(`## Language format ${finalVer}`);
            verWritten = true;
            continue;
        }
        const km = line.match(/^([ \t]*)([A-Za-z0-9_.-]+)\s*=(.*)$/);
        if (!km) {
            outLines.push(line);
            continue;
        }
        const [, indent, key] = km;
        if (merged.has(key)) {
            outLines.push(`${indent}${key} = ${merged.get(key)}`);
        }
    }

    // Preserve any obsolete keys as commented footer unless pruneObsolete is set
    if (!body.pruneObsolete) {
        const obsolete = [...target.entries.keys()].filter((k) => !src.entries.has(k));
        if (obsolete.length > 0) {
            outLines.push('', '## [OBSOLETE KEYS — removed or renamed in en_US.lang; review and delete once migrated]');
            for (const k of obsolete) outLines.push(`# ${k} = ${target.entries.get(k).value}`);
        }
    }

    const content = outLines.join(src.eol).replace(/[\r\n]+$/, '');
    fs.writeFileSync(targetPath, content, 'utf8');
    console.log(`[${formatTime(new Date().toISOString())}] [LANG] Saved ${savedCount} edit(s) to shaders/lang/${locale}.lang (missing: ${remainingMissing})`);
    return { ok: true, locale, savedCount, format: finalVer, remainingMissing };
}

// Embedded offline adaptive light/dark dashboard HTML
function renderDashboardHtml() {
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>SDV Live Verification & Tools Server</title>
<style>
  :root {
    --bg: #f6f8fa; --surface: #ffffff; --border: #d0d7de; --text: #1f2328; --muted: #59636e;
    --pass: #1a7f37; --pass-bg: #dafbe1; --warn: #9a6700; --warn-bg: #fff8c5;
    --fail: #cf222e; --fail-bg: #ffebe9; --accent: #0969da; --code-bg: #f0f3f6;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #0d1117; --surface: #161b22; --border: #30363d; --text: #e6edf3; --muted: #8b949e;
      --pass: #3fb950; --pass-bg: #12261e; --warn: #d29922; --warn-bg: #2b2111;
      --fail: #f85149; --fail-bg: #2d1619; --accent: #58a6ff; --code-bg: #0b0f14;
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
  button, input, select { background: var(--bg); color: var(--text); border: 1px solid var(--border); border-radius: 6px; padding: 6px 10px; font-size: 0.84rem; }
  button { cursor: pointer; font-weight: 600; }
  button:hover { border-color: var(--accent); color: var(--accent); }
  button.active { background: var(--accent); color: #fff; border-color: var(--accent); }
  button.applyBtn { border-color: var(--warn); color: var(--warn); }
  button.applyBtn:hover { background: var(--warn); color: #fff; }
  button.dangerBtn { border-color: var(--fail); color: var(--fail); }
  button.dangerBtn:hover { background: var(--fail); color: #fff; }
  button:disabled { opacity: 0.5; cursor: wait; }
  main { max-width: 1260px; margin: 18px auto; padding: 0 18px 32px; display: grid; grid-template-columns: 1fr 330px; gap: 16px; }
  main.tools-grid { grid-template-columns: 1.05fr 0.95fr; }
  @media (max-width: 960px) { main, main.tools-grid { grid-template-columns: 1fr; } }
  .hidden { display: none !important; }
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
  .tabs { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
  .form-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 8px; margin-top: 10px; }
  .field { display: flex; flex-direction: column; gap: 3px; font-size: 0.78rem; color: var(--muted); }
  .field input, .field select { width: 100%; }
  .checks { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 8px; font-size: 0.82rem; }
  .checks label { display: inline-flex; align-items: center; gap: 5px; cursor: pointer; }
  .btn-row { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; align-items: center; }
  .cmd-preview { margin-top: 8px; padding: 7px 10px; background: var(--code-bg); border: 1px solid var(--border); border-radius: 6px; font-size: 0.78rem; word-break: break-all; color: var(--muted); }
  .console-wrap { position: sticky; top: 82px; }
  pre.console { margin: 10px 0 0; padding: 12px; background: var(--code-bg); border: 1px solid var(--border); border-radius: 8px; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 0.79rem; max-height: 68vh; overflow: auto; white-space: pre-wrap; word-break: break-word; }
  main.lang-grid { grid-template-columns: 1fr; }
  .prog-bar { height: 8px; background: var(--code-bg); border: 1px solid var(--border); border-radius: 999px; overflow: hidden; margin-top: 8px; }
  .prog-fill { height: 100%; background: var(--pass); transition: width 0.2s; }
  .tr-row { display: grid; grid-template-columns: 1fr 1.15fr; gap: 12px; padding: 10px 0; border-top: 1px solid var(--border); align-items: start; }
  .tr-row:first-child { border-top: 0; padding-top: 4px; }
  @media (max-width: 820px) { .tr-row { grid-template-columns: 1fr; } }
  .tr-key { font-size: 0.78rem; font-weight: 700; display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
  .tr-en { margin-top: 4px; font-size: 0.84rem; background: var(--code-bg); padding: 6px 8px; border-radius: 6px; }
  .tr-input { width: 100%; background: var(--bg); color: var(--text); border: 1px solid var(--border); border-radius: 6px; padding: 6px 8px; font-size: 0.84rem; font-family: inherit; resize: vertical; }
  .tr-input.dirty { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
  .tr-input.bad { border-color: var(--fail); }
  .mc-a { color: #2da44e; font-weight: 600; } .mc-b { color: #0997b3; font-weight: 600; }
  .mc-c { color: #d1242f; font-weight: 600; } .mc-d { color: #a475f9; font-weight: 600; }
  .mc-e { color: #bf8700; font-weight: 600; } .mc-2 { color: #1a7f37; font-weight: 600; }
  .mc-9 { color: #3b82f6; font-weight: 600; }
  @media (prefers-color-scheme: dark) {
    .mc-a { color: #55ff55; } .mc-b { color: #55ffff; } .mc-c { color: #ff5555; }
    .mc-d { color: #ff55ff; } .mc-e { color: #ffff55; } .mc-2 { color: #00aa00; } .mc-9 { color: #5555ff; }
  }
</style>
</head>
<body>
<header>
  <div>
    <h1>
      <span>SDV Verification &amp; Tools</span>
      <span id="statusPill" class="pill pass"><span class="dot"></span><span>CONNECTING</span></span>
    </h1>
    <div id="metaLine" class="meta">Waiting for scan...</div>
  </div>
  <div class="controls">
    <button class="viewBtn active" data-view="diag">Diagnostics</button>
    <button class="viewBtn" data-view="tools">Tools &amp; Commands</button>
    <button class="viewBtn" data-view="lang">Translator UI</button>
    <span id="diagControls" class="controls">
      <input id="searchBox" type="search" placeholder="Filter issues or files...">
      <button class="filterBtn active" data-filter="all">All</button>
      <button class="filterBtn" data-filter="errors">Errors</button>
      <button class="filterBtn" data-filter="warnings">Warnings</button>
    </span>
    <button id="toggleDocsBtn">Docs: ON</button>
    <button id="rescanBtn">Re-scan Now</button>
  </div>
</header>

<main id="diagView">
  <section id="sectionsCol"></section>
  <aside>
    <div class="card">
      <div class="sec-title" style="margin-bottom:8px">Live Scan History</div>
      <div id="historyCol"></div>
    </div>
  </aside>
</main>

<main id="toolsView" class="tools-grid hidden">
  <section>
    <div class="card">
      <div class="sec-title">Quick Actions</div>
      <div class="sec-sum">One-click read-only audits &amp; release packaging. All mutating commands below default to Dry Run.</div>
      <div class="btn-row">
        <button onclick="runTool('sync-lang.mjs',['--status'])">Translator Status</button>
        <button onclick="runTool('sync-dim-options.mjs',['--audit'])">Audit Dim Options</button>
        <button onclick="runTool('sync-worlds.mjs',['--check'])">Check Wrapper Parity</button>
        <button onclick="runTool('create-program.mjs',['--list-presets'])">List Program Presets</button>
        <button onclick="runTool('package-release.mjs',['--dry-run'])">Preview Release .zip</button>
        <button class="applyBtn" onclick="runTool('package-release.mjs',['--release'],true)">Build Release .zip</button>
      </div>
    </div>

    <div class="tabs">
      <button class="toolTab active" data-tab="programs">Programs</button>
      <button class="toolTab" data-tab="dimensions">Dimensions</button>
      <button class="toolTab" data-tab="ids">Block &amp; Entity IDs</button>
      <button class="toolTab" data-tab="translators">Translators</button>
    </div>

    <!-- PROGRAMS TAB -->
    <div id="tab-programs" class="toolPanel">
      <div class="card">
        <div class="sec-title">Shift / Insert Numbered Passes (<span class="mono">shift-programs.mjs</span>)</div>
        <div class="form-grid">
          <label class="field">Stage<select id="sp-stage"><option>composite</option><option>deferred</option><option>prepare</option><option>begin</option><option>setup</option><option>shadowcomp</option></select></label>
          <label class="field">Mode<select id="sp-mode"><option value="at">Insert at index (--at)</option><option value="from">Shift range (--from / --by)</option></select></label>
          <label class="field">Index / From (0, N, end)<input id="sp-at" value="4"></label>
          <label class="field">Count / Delta (--by)<input id="sp-count" value="1"></label>
          <label class="field">Optional --to max<input id="sp-to" placeholder="optional"></label>
          <label class="field">RENDERTARGETS<input id="sp-rt" value="0"></label>
        </div>
        <div class="checks">
          <label><input type="checkbox" id="sp-create" checked> Create boilerplate (--create)</label>
        </div>
        <div class="btn-row">
          <button onclick="execShiftPrograms(false)">Dry Run</button>
          <button class="applyBtn" onclick="execShiftPrograms(true)">Apply</button>
        </div>
      </div>

      <div class="card">
        <div class="sec-title">Scaffold Any Program (<span class="mono">create-program.mjs</span>)</div>
        <div class="sec-sum">Pick Program Kind to auto-select boilerplate, RENDERTARGETS, and SDV property defines (GBUFFERS / SHADOW / integer DEFERRED-COMPOSITE N / curated mod properties).</div>
        <div class="form-grid">
          <label class="field">Program Name<input id="cp-name" placeholder="gbuffers_custom / composite15 / voxy_custom"></label>
          <label class="field">Program Kind (--kind)<select id="cp-kind"><option value="auto">Auto (from name/preset)</option><option value="gbuffer">Gbuffer (GBUFFERS, RT 0,1,2,3)</option><option value="deferred">Deferred / Post (integer pass, RT 0)</option><option value="shadow">Shadow (SHADOW, RT 0)</option><option value="compute">Compute (.csh, GLSL 430+)</option><option value="custom">Custom / Minimal</option></select></label>
          <label class="field">Preset (optional)<input id="cp-preset" placeholder="auto or preset name"></label>
          <label class="field">Stages (optional)<input id="cp-stages" placeholder="vsh,fsh | glsl | csh | json"></label>
          <label class="field">Subdir under main/<input id="cp-subdir" placeholder="auto (gbuffers/shadow/modded)"></label>
          <label class="field">GLSL Version<input id="cp-glsl" placeholder="330 compatibility"></label>
          <label class="field">RENDERTARGETS<input id="cp-rt" placeholder="auto (0,1,2,3 or 0)"></label>
          <label class="field">Program Properties (#define)<input id="cp-define" placeholder="auto; add e.g. WATER or STAGE=2"></label>
          <label class="field">Custom Entry Point<input id="cp-entry" placeholder="void myMod_emit(...)"></label>
        </div>
        <div class="checks">
          <label><input type="checkbox" id="cp-novers"> Omit #version (--no-version)</label>
          <label><input type="checkbox" id="cp-root"> Root shaders/ (--root)</label>
          <label><input type="checkbox" id="cp-overwrite"> Allow overwrite (--overwrite)</label>
        </div>
        <div class="btn-row">
          <button onclick="execCreateProgram(false)">Dry Run</button>
          <button class="applyBtn" onclick="execCreateProgram(true)">Apply</button>
        </div>
      </div>

      <div class="card">
        <div class="sec-title">Promote / Mirror Program Across Worlds (<span class="mono">sync-worlds.mjs</span>)</div>
        <div class="form-grid">
          <label class="field">Program Name (blank = --mirror)<input id="pm-name" placeholder="composite15 or blank"></label>
          <label class="field">Source World (--from)<input id="pm-from" value="world0"></label>
        </div>
        <div class="btn-row">
          <button onclick="execPromote(false)">Dry Run</button>
          <button class="applyBtn" onclick="execPromote(true)">Apply</button>
        </div>
      </div>
    </div>

    <!-- DIMENSIONS TAB -->
    <div id="tab-dimensions" class="toolPanel hidden">
      <div class="card">
        <div class="sec-title">Add / Promote Dimension (<span class="mono">sync-worlds.mjs --add-dimension</span>)</div>
        <div class="form-grid">
          <label class="field">Folder (e.g. world-6 / world2)<input id="ad-folder" placeholder="world2"></label>
          <label class="field">Display Name<input id="ad-name" placeholder="Aether"></label>
          <label class="field">Dimension IDs (--dim-ids)<input id="ad-dimids" placeholder="aether:the_aether"></label>
          <label class="field">Template World (--from)<input id="ad-from" value="world0"></label>
          <label class="field">Parent Screen<input id="ad-parent" value="CONFIGURATION"></label>
        </div>
        <div class="checks">
          <label><input type="checkbox" id="ad-movedim"> Detach existing dim IDs (--move-dim-ids)</label>
        </div>
        <div class="btn-row">
          <button onclick="execAddDim(false)">Dry Run</button>
          <button class="applyBtn" onclick="execAddDim(true)">Apply</button>
        </div>
      </div>

      <div class="card">
        <div class="sec-title">Move / Renumber Dimension (<span class="mono">sync-worlds.mjs --move-dimension</span>)</div>
        <div class="form-grid">
          <label class="field">Source Folder<input id="md-old" placeholder="world2"></label>
          <label class="field">Target Folder (--to)<input id="md-new" placeholder="world-5"></label>
        </div>
        <div class="btn-row">
          <button onclick="execMoveDim(false)">Dry Run</button>
          <button class="applyBtn" onclick="execMoveDim(true)">Apply</button>
        </div>
      </div>

      <div class="card">
        <div class="sec-title">Delete Dimension (<span class="mono">sync-worlds.mjs --delete-dimension</span>)</div>
        <div class="form-grid">
          <label class="field">Target Folder<input id="dd-folder" placeholder="world-5"></label>
          <label class="field">Reassign Dim IDs To (optional)<input id="dd-reassign" placeholder="world-1"></label>
        </div>
        <div class="btn-row">
          <button onclick="execDeleteDim(false)">Dry Run</button>
          <button class="dangerBtn" onclick="execDeleteDim(true)">Apply Delete</button>
        </div>
      </div>
    </div>

    <!-- BLOCK / ENTITY IDS TAB -->
    <div id="tab-ids" class="toolPanel hidden">
      <div class="card">
        <div class="sec-title">Inspect / Find Gap (<span class="mono">shift-ids.mjs</span>)</div>
        <div class="form-grid">
          <label class="field">Type<select id="id-type"><option value="block">block.properties</option><option value="entity">entity.properties</option></select></label>
          <label class="field">Range (A..B)<input id="id-range" value="12500..12530"></label>
          <label class="field">Gap Count<input id="id-gapcount" value="1"></label>
        </div>
        <div class="btn-row">
          <button onclick="execIdInspect('list')">List IDs</button>
          <button onclick="execIdInspect('gap')">Find Free Gap</button>
        </div>
      </div>

      <div class="card">
        <div class="sec-title">Insert / Shift IDs + Rewrite GLSL (<span class="mono">shift-ids.mjs</span>)</div>
        <div class="form-grid">
          <label class="field">At ID (--at)<input id="id-at" placeholder="12505"></label>
          <label class="field">Count (--count)<input id="id-count" value="1"></label>
          <label class="field">Max ID (--to)<input id="id-to" placeholder="12599"></label>
          <label class="field">New Entry (--create)<input id="id-create" placeholder="minecraft:copper_bulb"></label>
          <label class="field">Comment (--comment)<input id="id-comment" placeholder="Copper bulb"></label>
        </div>
        <div class="btn-row">
          <button onclick="execIdShift(false)">Dry Run</button>
          <button class="applyBtn" onclick="execIdShift(true)">Apply</button>
        </div>
      </div>

      <div class="card">
        <div class="sec-title">Delete Block / Entity ID (<span class="mono">shift-ids.mjs --delete</span>)</div>
        <div class="sec-sum">Blocks deletion automatically if any GLSL shader still references the ID (unless --force is checked).</div>
        <div class="form-grid">
          <label class="field">ID to Delete (--delete)<input id="id-del" placeholder="12521"></label>
        </div>
        <div class="checks">
          <label><input type="checkbox" id="id-delforce"> Force delete even if referenced in GLSL (--force)</label>
        </div>
        <div class="btn-row">
          <button onclick="execIdDelete(false)">Dry Run</button>
          <button class="dangerBtn" onclick="execIdDelete(true)">Apply Delete</button>
        </div>
      </div>
    </div>

    <!-- TRANSLATORS TAB -->
    <div id="tab-translators" class="toolPanel hidden">
      <div class="card">
        <div class="sec-title">Check / Init / Sync Locale (<span class="mono">sync-lang.mjs</span>)</div>
        <div class="form-grid">
          <label class="field">Locale (e.g. zh_CN, es_ES)<input id="lg-locale" value="zh_CN"></label>
          <label class="field">Action<select id="lg-action"><option value="check">Audit Locale (--check)</option><option value="sync">Sync Existing (--sync)</option><option value="init">Init New Locale (--init)</option></select></label>
        </div>
        <div class="checks">
          <label><input type="checkbox" id="lg-listmiss"> List missing keys</label>
          <label><input type="checkbox" id="lg-listobs"> List obsolete keys</label>
          <label><input type="checkbox" id="lg-prune"> Prune obsolete (--prune-obsolete)</label>
        </div>
        <div class="btn-row">
          <button onclick="execLang(false)">Run / Dry Run</button>
          <button class="applyBtn" onclick="execLang(true)">Apply (Init/Sync)</button>
        </div>
      </div>

      <div class="card">
        <div class="sec-title">Clone Translated Dimension Strings (<span class="mono">sync-lang.mjs --clone-dim</span>)</div>
        <div class="form-grid">
          <label class="field">Locale<input id="cd-locale" value="zh_CN"></label>
          <label class="field">From Screen<input id="cd-from" value="DIM0"></label>
          <label class="field">To Screen<input id="cd-to" value="DIMn5"></label>
          <label class="field">From Name<input id="cd-fromname" placeholder="Overworld (localized)"></label>
          <label class="field">To Name<input id="cd-toname" placeholder="Undergarden (localized)"></label>
        </div>
        <div class="btn-row">
          <button onclick="execCloneDim(false)">Dry Run</button>
          <button class="applyBtn" onclick="execCloneDim(true)">Apply</button>
        </div>
      </div>
    </div>
  </section>

  <aside>
    <div class="card console-wrap">
      <div class="sec-head">
        <span class="sec-title">Command Output</span>
        <span id="cmdBadge" class="pill pass">IDLE</span>
      </div>
      <div id="cmdPreview" class="cmd-preview mono">Select any tool action on the left...</div>
      <div class="btn-row">
        <button id="copyCmdBtn">Copy Command</button>
        <button id="clearCmdBtn">Clear Output</button>
      </div>
      <pre id="cmdOutput" class="console">Ready. All mutating tools default to Dry Run.</pre>
    </div>
  </aside>
</main>

<!-- TRANSLATOR STUDIO VIEW -->
<main id="langView" class="lang-grid hidden">
  <section>
    <div class="card">
      <div class="sec-head" style="flex-wrap:wrap;gap:10px">
        <div class="controls">
          <span class="sec-title">Locale:</span>
          <select id="trLocaleSelect"></select>
          <button id="trNewLocaleBtn">+ New Locale</button>
          <span id="trStatsPill" class="pill pass">Loading...</span>
        </div>
        <div class="controls">
          <label style="font-size:0.8rem;display:inline-flex;align-items:center;gap:5px"><input type="checkbox" id="trBumpVer"> Bump format version</label>
          <button id="trSaveBtn" class="applyBtn" disabled>Save Edits (0)</button>
        </div>
      </div>
      <div class="prog-bar"><div id="trProgFill" class="prog-fill" style="width:0%"></div></div>
      <div class="btn-row" style="margin-top:10px">
        <input id="trSearch" type="search" placeholder="Search key, English, or translation..." style="min-width:240px">
        <button class="trFilterBtn active" data-trf="all">All</button>
        <button class="trFilterBtn" data-trf="missing">Missing</button>
        <button class="trFilterBtn" data-trf="color">Color Issues</button>
        <button class="trFilterBtn" data-trf="same">Same as EN</button>
        <button class="trFilterBtn" data-trf="dim">Dimensions (DIM*)</button>
        <button class="trFilterBtn" data-trf="dirty">Unsaved Edits</button>
        <span id="trPageInfo" class="meta" style="margin-left:auto"></span>
        <button id="trPrevPage">&larr; Prev</button>
        <button id="trNextPage">Next &rarr;</button>
      </div>
    </div>

    <div class="card" id="trTableWrap">
      <div class="sec-sum">Select a locale above to start translating with live Minecraft § color previews.</div>
    </div>
  </section>
</main>

<script>
let state = null;
let filterMode = 'all';
let searchTerm = '';
let lastCmd = '';

function esc(s) {
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}
function val(id) { return (document.getElementById(id)?.value || '').trim(); }
function chk(id) { return Boolean(document.getElementById(id)?.checked); }

async function runTool(tool, args, confirmApply = false) {
  const q = (s) => (/[\\s"]/.test(s) ? '"' + s.replace(/"/g, '\\\\"') + '"' : s);
  const cmdStr = 'node tools/' + tool + (args.length ? ' ' + args.map(q).join(' ') : '');
  if (confirmApply && !window.confirm('Apply changes to disk?\\n\\n' + cmdStr)) return;

  lastCmd = cmdStr;
  document.getElementById('cmdPreview').textContent = '$ ' + cmdStr;
  const badge = document.getElementById('cmdBadge');
  badge.className = 'pill warn';
  badge.textContent = 'RUNNING...';
  document.getElementById('cmdOutput').textContent = 'Executing ' + cmdStr + '...';

  try {
    const res = await fetch('/api/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tool, args }),
    });
    const data = await res.json();
    if (data.error) {
      badge.className = 'pill fail';
      badge.textContent = 'ERROR';
      document.getElementById('cmdOutput').textContent = data.error;
      return;
    }
    badge.className = 'pill ' + (data.ok ? 'pass' : 'fail');
    badge.textContent = (data.ok ? 'EXIT 0' : 'EXIT ' + data.exitCode) + ' (' + data.durationMs + 'ms)';
    const combined = [data.stdout, data.stderr].filter(Boolean).join('\\n--- stderr ---\\n');
    document.getElementById('cmdOutput').textContent = combined || '(no output)';
  } catch (e) {
    badge.className = 'pill fail';
    badge.textContent = 'NETWORK ERR';
    document.getElementById('cmdOutput').textContent = String(e);
  }
}

function execShiftPrograms(apply) {
  const args = ['--stage', val('sp-stage')];
  if (val('sp-mode') === 'at') {
    args.push('--at', val('sp-at') || '0', '--count', val('sp-count') || '1');
    if (chk('sp-create')) args.push('--create');
  } else {
    args.push('--from', val('sp-at') || '0', '--by', val('sp-count') || '1');
    if (val('sp-to')) args.push('--to', val('sp-to'));
  }
  if (val('sp-rt')) args.push('--rendertargets', val('sp-rt'));
  if (apply) args.push('--apply');
  runTool('shift-programs.mjs', args, apply);
}

function execCreateProgram(apply) {
  const name = val('cp-name');
  if (!name) return alert('Enter a program name first.');
  const args = [name];
  if (val('cp-kind') && val('cp-kind') !== 'auto') args.push('--kind', val('cp-kind'));
  if (val('cp-preset')) args.push('--preset', val('cp-preset'));
  if (val('cp-stages')) args.push('--stages', val('cp-stages'));
  if (val('cp-subdir')) args.push('--subdir', val('cp-subdir'));
  if (val('cp-glsl')) args.push('--glsl', val('cp-glsl'));
  if (val('cp-rt')) args.push('--rendertargets', val('cp-rt'));
  if (val('cp-define')) args.push('--define', val('cp-define'));
  if (val('cp-entry')) args.push('--entry', val('cp-entry'));
  if (chk('cp-novers')) args.push('--no-version');
  if (chk('cp-root')) args.push('--root');
  if (chk('cp-overwrite')) args.push('--overwrite');
  if (apply) args.push('--apply');
  runTool('create-program.mjs', args, apply);
}

function execPromote(apply) {
  const name = val('pm-name');
  const args = name ? ['--promote', name] : ['--mirror'];
  if (val('pm-from')) args.push('--from', val('pm-from'));
  if (apply) args.push('--apply');
  runTool('sync-worlds.mjs', args, apply);
}

function execAddDim(apply) {
  const folder = val('ad-folder');
  if (!folder) return alert('Enter a target folder (e.g. world2 or world-6).');
  const args = ['--add-dimension', folder];
  if (val('ad-name')) args.push('--name', val('ad-name'));
  if (val('ad-dimids')) args.push('--dim-ids', val('ad-dimids'));
  if (val('ad-from')) args.push('--from', val('ad-from'));
  if (val('ad-parent')) args.push('--parent-screen', val('ad-parent'));
  if (chk('ad-movedim')) args.push('--move-dim-ids');
  if (apply) args.push('--apply');
  runTool('sync-worlds.mjs', args, apply);
}

function execMoveDim(apply) {
  const o = val('md-old'), n = val('md-new');
  if (!o || !n) return alert('Enter both source and target folders.');
  const args = ['--move-dimension', o, '--to', n];
  if (apply) args.push('--apply');
  runTool('sync-worlds.mjs', args, apply);
}

function execDeleteDim(apply) {
  const f = val('dd-folder');
  if (!f) return alert('Enter target folder to delete.');
  const args = ['--delete-dimension', f];
  if (val('dd-reassign')) args.push('--reassign-dim-ids', val('dd-reassign'));
  if (apply) args.push('--apply');
  runTool('sync-worlds.mjs', args, apply);
}

function execIdInspect(mode) {
  const args = ['--type', val('id-type')];
  if (mode === 'list') {
    args.push('--list');
    if (val('id-range')) args.push('--range', val('id-range'));
  } else {
    args.push('--find-gap', val('id-range') || '12500..12599', '--count', val('id-gapcount') || '1');
  }
  runTool('shift-ids.mjs', args, false);
}

function execIdShift(apply) {
  const at = val('id-at');
  if (!at) return alert('Enter --at ID first.');
  const args = ['--type', val('id-type'), '--at', at, '--count', val('id-count') || '1'];
  if (val('id-to')) args.push('--to', val('id-to'));
  if (val('id-create')) args.push('--create', val('id-create'));
  if (val('id-comment')) args.push('--comment', val('id-comment'));
  if (apply) args.push('--apply');
  runTool('shift-ids.mjs', args, apply);
}

function execIdDelete(apply) {
  const id = val('id-del');
  if (!id) return alert('Enter an ID to delete.');
  const args = ['--type', val('id-type'), '--delete', id];
  if (chk('id-delforce')) args.push('--force');
  if (apply) args.push('--apply');
  runTool('shift-ids.mjs', args, apply);
}

function execLang(apply) {
  const loc = val('lg-locale') || 'all';
  const act = val('lg-action');
  const args = ['--' + act, loc];
  if (act === 'check') {
    if (chk('lg-listmiss')) args.push('--list-missing');
    if (chk('lg-listobs')) args.push('--list-obsolete');
  } else {
    if (act === 'sync' && chk('lg-prune')) args.push('--prune-obsolete');
    if (apply) args.push('--apply');
  }
  runTool('sync-lang.mjs', args, act !== 'check' && apply);
}

function execCloneDim(apply) {
  const loc = val('cd-locale'), fromD = val('cd-from'), toD = val('cd-to'), fn = val('cd-fromname'), tn = val('cd-toname');
  if (!loc || !fromD || !toD || !fn || !tn) return alert('Fill in locale, from/to screens, and from/to names.');
  const args = ['--clone-dim', loc, '--from', fromD, '--to', toD, '--from-name', fn, '--to-name', tn];
  if (apply) args.push('--apply');
  runTool('sync-lang.mjs', args, apply);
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

// ============================================================================
// Translator Studio Frontend
// ============================================================================
let trData = null;
let trDirty = new Map(); // key -> editedValue
let trFilter = 'all';
let trSearch = '';
let trPage = 0;
const TR_PAGE_SIZE = 40;

function renderMcColored(text) {
  const parts = String(text).split(/(§[0-9a-fr])/gi);
  let curCls = '';
  let out = '';
  for (const p of parts) {
    if (/^§r$/i.test(p)) { curCls = ''; continue; }
    if (/^§([0-9a-f])$/i.test(p)) { curCls = 'mc-' + p[1].toLowerCase(); continue; }
    out += curCls ? '<span class="' + curCls + '">' + esc(p) + '</span>' : esc(p);
  }
  return out;
}

function checkColorClient(key, enVal, trVal) {
  if (!key.endsWith('.comment') || !trVal) return null;
  const enOpens = (enVal.match(/§[0-9a-f]/gi) || []).map((c) => c.toLowerCase());
  const trOpens = (trVal.match(/§[0-9a-f]/gi) || []).map((c) => c.toLowerCase());
  const trResets = (trVal.match(/§r/gi) || []).length;
  if (trOpens.length !== trResets) return 'Unbalanced § tags (' + trOpens.length + ' color vs ' + trResets + ' §r)';
  const a = [...enOpens].sort().join(',');
  const b = [...trOpens].sort().join(',');
  if (a !== b) return 'Color mismatch: expected [' + (a || 'none') + '], found [' + (b || 'none') + ']';
  return null;
}

async function loadLangList(selectLocale = null) {
  const res = await fetch('/api/lang/list');
  const d = await res.json();
  const sel = document.getElementById('trLocaleSelect');
  sel.innerHTML = d.locales.map((l) =>
    '<option value="' + esc(l.locale) + '">' + esc(l.locale) + ' (' + l.pct + '% &middot; ' + esc(l.format) + ')</option>'
  ).join('');
  const target = selectLocale || (d.locales[0] && d.locales[0].locale);
  if (target) {
    if (![...sel.options].some((o) => o.value === target)) {
      sel.innerHTML += '<option value="' + esc(target) + '">' + esc(target) + ' (new)</option>';
    }
    sel.value = target;
    await loadLangLocale(target);
  }
}

async function loadLangLocale(locale) {
  trDirty.clear();
  trPage = 0;
  updateSaveBtn();
  const res = await fetch('/api/lang/entries?locale=' + encodeURIComponent(locale));
  trData = await res.json();
  renderLangStudio();
}

function updateSaveBtn() {
  const btn = document.getElementById('trSaveBtn');
  btn.textContent = 'Save Edits (' + trDirty.size + ')';
  btn.disabled = trDirty.size === 0;
}

function getFilteredLangEntries() {
  if (!trData) return [];
  const q = trSearch.trim().toLowerCase();
  return trData.entries.filter((e) => {
    const curVal = trDirty.has(e.key) ? trDirty.get(e.key) : e.value;
    if (trFilter === 'missing' && curVal) return false;
    if (trFilter === 'color' && e.status !== 'color' && !checkColorClient(e.key, e.en, curVal)) return false;
    if (trFilter === 'same' && e.status !== 'same') return false;
    if (trFilter === 'dim' && !/^(screen\.DIM|option\.WORLD|value\.WORLD)/.test(e.key)) return false;
    if (trFilter === 'dirty' && !trDirty.has(e.key)) return false;
    if (q && !e.key.toLowerCase().includes(q) && !e.en.toLowerCase().includes(q) && !curVal.toLowerCase().includes(q)) return false;
    return true;
  });
}

function renderLangStudio() {
  if (!trData) return;
  const pct = trData.total ? ((trData.present / trData.total) * 100).toFixed(1) : '100.0';
  document.getElementById('trProgFill').style.width = pct + '%';
  const pill = document.getElementById('trStatsPill');
  pill.className = 'pill ' + (trData.colorErrors > 0 ? 'fail' : (trData.missing > 0 ? 'warn' : 'pass'));
  pill.textContent = trData.present + '/' + trData.total + ' (' + pct + '%) · ' + trData.format + ' vs ' + trData.sourceFormat + ' · ' + trData.colorErrors + ' color err';

  const list = getFilteredLangEntries();
  const totalPages = Math.max(1, Math.ceil(list.length / TR_PAGE_SIZE));
  if (trPage >= totalPages) trPage = totalPages - 1;
  const slice = list.slice(trPage * TR_PAGE_SIZE, (trPage + 1) * TR_PAGE_SIZE);
  document.getElementById('trPageInfo').textContent = list.length + ' match(es) · Page ' + (trPage + 1) + '/' + totalPages;
  document.getElementById('trPrevPage').disabled = trPage <= 0;
  document.getElementById('trNextPage').disabled = trPage >= totalPages - 1;

  const wrap = document.getElementById('trTableWrap');
  if (slice.length === 0) {
    wrap.innerHTML = '<div class="sec-sum">No keys match this filter.</div>';
    return;
  }

  wrap.innerHTML = slice.map((e) => {
    const curVal = trDirty.has(e.key) ? trDirty.get(e.key) : e.value;
    const isDirty = trDirty.has(e.key);
    const liveErr = checkColorClient(e.key, e.en, curVal);
    const badgeCls = liveErr ? 'fail' : (!curVal ? 'warn' : (isDirty ? 'pass' : (e.status === 'same' ? 'warn' : 'pass')));
    const badgeTxt = liveErr ? 'COLOR ERR' : (!curVal ? 'MISSING' : (isDirty ? 'EDITED' : (e.status === 'same' ? 'SAME AS EN' : 'OK')));
    const isComment = e.key.endsWith('.comment');
    const tagsHint = e.expectedColors.length ? '<span class="mono" style="font-size:0.74rem;color:var(--muted)">tags: ' + esc(e.expectedColors.join(' ')) + '</span>' : '';
    const inputEl = isComment
      ? '<textarea class="tr-input' + (isDirty ? ' dirty' : '') + (liveErr ? ' bad' : '') + '" rows="2" data-key="' + esc(e.key) + '" placeholder="Enter translation...">' + esc(curVal) + '</textarea>'
      : '<input class="tr-input' + (isDirty ? ' dirty' : '') + (liveErr ? ' bad' : '') + '" data-key="' + esc(e.key) + '" value="' + esc(curVal) + '" placeholder="Enter translation...">';

    return '<div class="tr-row">' +
      '<div>' +
        '<div class="tr-key"><span class="mono">' + esc(e.key) + '</span><span class="pill ' + badgeCls + '">' + badgeTxt + '</span>' + tagsHint + '</div>' +
        '<div class="tr-en">' + renderMcColored(e.en) + '</div>' +
      '</div>' +
      '<div>' +
        inputEl +
        '<div class="btn-row" style="margin-top:5px">' +
          '<button type="button" class="trCopyEn" data-key="' + esc(e.key) + '" style="padding:3px 8px;font-size:0.76rem">Copy EN</button>' +
          (e.expectedColors.length ? '<button type="button" class="trInsertTags" data-key="' + esc(e.key) + '" style="padding:3px 8px;font-size:0.76rem">Append ' + esc(e.expectedColors[0]) + '...§r</button>' : '') +
          '<span class="trErrMsg" data-errkey="' + esc(e.key) + '" style="font-size:0.76rem;color:var(--fail)">' + esc(liveErr || '') + '</span>' +
        '</div>' +
      '</div>' +
    '</div>';
  }).join('');

  wrap.querySelectorAll('.tr-input').forEach((inp) => {
    inp.addEventListener('input', () => {
      const k = inp.dataset.key;
      const orig = trData.entries.find((x) => x.key === k);
      const nextVal = inp.value;
      if (orig && nextVal === orig.value) trDirty.delete(k);
      else trDirty.set(k, nextVal);
      inp.classList.toggle('dirty', trDirty.has(k));
      const errMsg = orig ? checkColorClient(k, orig.en, nextVal) : null;
      inp.classList.toggle('bad', Boolean(errMsg));
      const errEl = wrap.querySelector('[data-errkey="' + CSS.escape(k) + '"]');
      if (errEl) errEl.textContent = errMsg || '';
      updateSaveBtn();
    });
  });

  wrap.querySelectorAll('.trCopyEn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const k = btn.dataset.key;
      const orig = trData.entries.find((x) => x.key === k);
      const inp = wrap.querySelector('.tr-input[data-key="' + CSS.escape(k) + '"]');
      if (orig && inp) { inp.value = orig.en; inp.dispatchEvent(new Event('input')); }
    });
  });

  wrap.querySelectorAll('.trInsertTags').forEach((btn) => {
    btn.addEventListener('click', () => {
      const k = btn.dataset.key;
      const orig = trData.entries.find((x) => x.key === k);
      const inp = wrap.querySelector('.tr-input[data-key="' + CSS.escape(k) + '"]');
      if (orig && inp && orig.expectedColors.length) {
        inp.value = (inp.value ? inp.value + ' ' : '') + orig.expectedColors[0] + 'text§r';
        inp.dispatchEvent(new Event('input'));
      }
    });
  });
}

document.getElementById('trLocaleSelect').addEventListener('change', (e) => loadLangLocale(e.target.value));
document.getElementById('trNewLocaleBtn').addEventListener('click', async () => {
  const loc = window.prompt('Enter new Minecraft locale code (e.g. es_ES, fr_FR, ja_JP, de_DE):');
  if (!loc) return;
  const clean = loc.trim().replace(/\.lang$/i, '');
  if (!/^[a-z]{2,3}_[A-Za-z0-9]{2,4}$/.test(clean) || clean === 'en_US') {
    return alert('Invalid locale code. Example: es_ES');
  }
  await loadLangList(clean);
});
document.getElementById('trSearch').addEventListener('input', (e) => { trSearch = e.target.value; trPage = 0; renderLangStudio(); });
document.querySelectorAll('.trFilterBtn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.trFilterBtn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    trFilter = btn.dataset.trf;
    trPage = 0;
    renderLangStudio();
  });
});
document.getElementById('trPrevPage').addEventListener('click', () => { if (trPage > 0) { trPage--; renderLangStudio(); } });
document.getElementById('trNextPage').addEventListener('click', () => { trPage++; renderLangStudio(); });
document.getElementById('trSaveBtn').addEventListener('click', async () => {
  if (!trData || trDirty.size === 0) return;
  const updates = Object.fromEntries(trDirty.entries());
  const btn = document.getElementById('trSaveBtn');
  btn.disabled = true;
  btn.textContent = 'Saving...';
  const res = await fetch('/api/lang/save', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ locale: trData.locale, updates, bumpVersion: chk('trBumpVer') }),
  });
  const out = await res.json();
  if (out.error) {
    alert('Save failed: ' + out.error);
    updateSaveBtn();
    return;
  }
  await loadLangList(trData.locale);
});

document.querySelectorAll('.viewBtn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.viewBtn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    const v = btn.dataset.view;
    document.getElementById('diagView').classList.toggle('hidden', v !== 'diag');
    document.getElementById('diagControls').classList.toggle('hidden', v !== 'diag');
    document.getElementById('toolsView').classList.toggle('hidden', v !== 'tools');
    document.getElementById('langView').classList.toggle('hidden', v !== 'lang');
    if (v === 'lang' && !trData) loadLangList();
  });
});
document.querySelectorAll('.toolTab').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.toolTab').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    document.querySelectorAll('.toolPanel').forEach((p) => p.classList.add('hidden'));
    document.getElementById('tab-' + btn.dataset.tab).classList.remove('hidden');
  });
});
document.querySelectorAll('.filterBtn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.filterBtn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    filterMode = btn.dataset.filter;
    render();
  });
});
document.getElementById('searchBox').addEventListener('input', (e) => { searchTerm = e.target.value; render(); });
document.getElementById('rescanBtn').addEventListener('click', () => fetch('/api/scan', { method: 'POST' }));
document.getElementById('toggleDocsBtn').addEventListener('click', () => fetch('/api/toggle-docs', { method: 'POST' }));
document.getElementById('copyCmdBtn').addEventListener('click', () => {
  if (lastCmd && navigator.clipboard) navigator.clipboard.writeText(lastCmd);
});
document.getElementById('clearCmdBtn').addEventListener('click', () => {
  document.getElementById('cmdOutput').textContent = '';
  document.getElementById('cmdBadge').className = 'pill pass';
  document.getElementById('cmdBadge').textContent = 'IDLE';
});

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
        if (url.pathname === '/api/run' && req.method === 'POST') {
            readJsonBody(req)
                .then((body) => runToolScript(String(body.tool || ''), body.args))
                .then((result) => {
                    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                    res.end(JSON.stringify(result));
                })
                .catch((e) => {
                    res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
                    res.end(JSON.stringify({ error: String(e?.message || e) }));
                });
            return;
        }
        if (url.pathname === '/api/lang/list' && req.method === 'GET') {
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
            res.end(JSON.stringify(getLangList()));
            return;
        }
        if (url.pathname === '/api/lang/entries' && req.method === 'GET') {
            try {
                const loc = String(url.searchParams.get('locale') || '');
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
                res.end(JSON.stringify(getLangEntries(loc)));
            } catch (e) {
                res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ error: String(e?.message || e) }));
            }
            return;
        }
        if (url.pathname === '/api/lang/save' && req.method === 'POST') {
            readJsonBody(req, 512 * 1024)
                .then((body) => saveLangUpdates(body))
                .then((result) => {
                    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                    res.end(JSON.stringify(result));
                })
                .catch((e) => {
                    res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
                    res.end(JSON.stringify({ error: String(e?.message || e) }));
                });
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