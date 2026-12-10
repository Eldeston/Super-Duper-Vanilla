#!/usr/bin/env node
/**
 * Shader Dev & Community Toolkit — Clean Release Zip Packager
 * Adapted from Shadesmith's ProcessAndZip.kt using zero external dependencies.
 *
 * Usage:
 *   node tools/package-release.mjs --dry-run
 *   node tools/package-release.mjs                  # build/Super Duper Vanilla v1.3.9.h3-<branch>-<hash>.zip
 *   node tools/package-release.mjs --release        # build/Super Duper Vanilla v1.3.9.h3.zip
 *   node tools/package-release.mjs --release --name "My Shaderpack" [--version v1.4.0]
 *   node tools/package-release.mjs --out path.zip
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execSync } from 'node:child_process';
import { loadPackConfig } from './lib/pack-config.mjs';

const ROOT = process.cwd();
const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const isRelease = args.includes('--release');
const outIdx = args.indexOf('--out');
const nameIdx = args.indexOf('--name');
const versionIdx = args.indexOf('--version');
const noVersion = args.includes('--no-version');
const forcePack = args.includes('--force');
const repoUrlIdx = args.indexOf('--repo-url');
const repoBranchIdx = args.indexOf('--repo-branch');

// Shipping files & directories (strictly excludes .git, .docs, .agents, AGENTS.md, tools, build)
const INCLUDE_ROOT_FILES = ['LICENSE', 'README.md', 'CONTRIBUTORS.md', 'TRANSLATORS.md'];
const INCLUDE_DIRS = ['shaders'];

function getVersion() {
    const langPath = path.join(SHADERS_DIR, 'lang/en_US.lang');
    if (!fs.existsSync(langPath)) return 'dev';
    const lang = fs.readFileSync(langPath, 'utf8');
    const m = lang.match(/^\s*screen\.DEBUG\s*=\s*.+?\s+(v[\d][^\r\n]*)/m);
    return m ? m[1].trim() : 'dev';
}

function getGitMeta() {
    let branch = 'master';
    let hash = 'nogit';
    let repoUrl = null;
    try {
        branch = execSync('git rev-parse --abbrev-ref HEAD', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
        hash = execSync('git rev-parse --short HEAD', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch {
        branch = 'local';
    }
    try {
        const remote = execSync('git remote get-url origin', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
        const m = remote.match(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?$/i);
        if (m) repoUrl = `https://github.com/${m[1]}`;
    } catch {
        // ignore if no git remote
    }
    return { branch: branch.replace(/[^\w.-]+/g, '-'), rawBranch: branch, hash, repoUrl };
}

/**
 * Rewrites relative Markdown links pointing to files NOT included in the zip
 * (e.g. DOCUMENTATION.md, CONTRIBUTION.md, .docs/MODS.md) to their GitHub blob URLs.
 */
function rewriteExcludedLinks(mdText, relFilePath, includedRelSet, repoUrl, refBranch) {
    if (!repoUrl) return { text: mdText, rewrites: [] };
    const rewrites = [];
    const baseDir = path.posix.dirname(relFilePath);
    const next = mdText.replace(/(!?\[[^\]]*\]\()([^)\s]+)(\))/g, (full, pre, target, post) => {
        if (/^(https?:\/\/|mailto:|#)/i.test(target)) return full;
        const hashIdx = target.indexOf('#');
        const relPart = hashIdx !== -1 ? target.slice(0, hashIdx) : target;
        const anchor = hashIdx !== -1 ? target.slice(hashIdx) : '';
        const normalized = path.posix.normalize(baseDir === '.' ? relPart : path.posix.join(baseDir, relPart)).replace(/^\.\//, '');
        if (includedRelSet.has(normalized)) return full;
        const diskPath = path.join(ROOT, normalized);
        const kind = fs.existsSync(diskPath) && fs.statSync(diskPath).isDirectory() ? 'tree' : 'blob';
        const absUrl = `${repoUrl}/${kind}/${refBranch}/${normalized}${anchor}`;
        rewrites.push({ from: target, to: absUrl });
        return `${pre}${absUrl}${post}`;
    });
    return { text: next, rewrites };
}

function walkFiles(dir) {
    const out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name.startsWith('.')) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) out.push(...walkFiles(full));
        else out.push(full);
    }
    return out;
}

// Pure-JS CRC32 + ZIP builder (DEFLATE via node:zlib, zero external dependencies)
const crcTable = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    crcTable[i] = c >>> 0;
}
function crc32(buf) {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}

function createZip(entries) {
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    for (const { name, data } of entries) {
        const nameBuf = Buffer.from(name, 'utf8');
        const compressed = zlib.deflateRawSync(data, { level: 9 });
        const crc = crc32(data);

        const localHeader = Buffer.alloc(30);
        localHeader.writeUInt32LE(0x04034b50, 0);
        localHeader.writeUInt16LE(20, 4);
        localHeader.writeUInt16LE(0x0800, 6); // UTF-8 flag
        localHeader.writeUInt16LE(8, 8);      // DEFLATE
        localHeader.writeUInt16LE(0, 10);
        localHeader.writeUInt16LE(0, 12);
        localHeader.writeUInt32LE(crc, 14);
        localHeader.writeUInt32LE(compressed.length, 18);
        localHeader.writeUInt32LE(data.length, 22);
        localHeader.writeUInt16LE(nameBuf.length, 26);
        localHeader.writeUInt16LE(0, 28);

        localParts.push(localHeader, nameBuf, compressed);

        const centralHeader = Buffer.alloc(46);
        centralHeader.writeUInt32LE(0x02014b50, 0);
        centralHeader.writeUInt16LE(20, 4);
        centralHeader.writeUInt16LE(20, 6);
        centralHeader.writeUInt16LE(0x0800, 8);
        centralHeader.writeUInt16LE(8, 10);
        centralHeader.writeUInt16LE(0, 12);
        centralHeader.writeUInt16LE(0, 14);
        centralHeader.writeUInt32LE(crc, 16);
        centralHeader.writeUInt32LE(compressed.length, 20);
        centralHeader.writeUInt32LE(data.length, 24);
        centralHeader.writeUInt16LE(nameBuf.length, 28);
        centralHeader.writeUInt16LE(0, 30);
        centralHeader.writeUInt16LE(0, 32);
        centralHeader.writeUInt16LE(0, 34);
        centralHeader.writeUInt16LE(0, 36);
        centralHeader.writeUInt32LE(0, 38);
        centralHeader.writeUInt32LE(offset, 42);

        centralParts.push(centralHeader, nameBuf);
        offset += localHeader.length + nameBuf.length + compressed.length;
    }

    const centralSize = centralParts.reduce((s, b) => s + b.length, 0);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(0, 4);
    eocd.writeUInt16LE(0, 6);
    eocd.writeUInt16LE(entries.length, 8);
    eocd.writeUInt16LE(entries.length, 10);
    eocd.writeUInt32LE(centralSize, 12);
    eocd.writeUInt32LE(offset, 16);
    eocd.writeUInt16LE(0, 20);

    return Buffer.concat([...localParts, ...centralParts, eocd]);
}

const cfg = loadPackConfig(ROOT);
const SHADERS_DIR = cfg.shadersDir;
const defaultPackName = (() => {
    const cfgFile = path.join(ROOT, 'tools', 'pack.config.json');
    if (fs.existsSync(cfgFile)) {
        try {
            const parsed = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
            if (parsed.name) return parsed.name;
        } catch { /* ignore */ }
    }
    return path.basename(ROOT);
})();
const rawNameArg = nameIdx !== -1 && args[nameIdx + 1] !== undefined ? String(args[nameIdx + 1]) : '';
const packName = (rawNameArg.trim() || defaultPackName)
    .replace(/\.zip$/i, '')
    .replace(/[<>:"/\\|?*]+/g, '')
    .trim() || defaultPackName;
const detectedVersion = getVersion();
const version = noVersion
    ? ''
    : (versionIdx !== -1 && args[versionIdx + 1] !== undefined
        ? String(args[versionIdx + 1]).replace(/[<>:"/\\|?*]+/g, '').trim()
        : detectedVersion);
const { branch, rawBranch, hash, repoUrl: detectedRepoUrl } = getGitMeta();
const repoUrl = (repoUrlIdx !== -1 && args[repoUrlIdx + 1] ? args[repoUrlIdx + 1] : detectedRepoUrl || '').replace(/\/+$/, '');
const repoBranch = repoBranchIdx !== -1 && args[repoBranchIdx + 1]
    ? args[repoBranchIdx + 1]
    : (rawBranch && rawBranch !== 'HEAD' && rawBranch !== 'local' ? rawBranch : 'master');
const baseStem = version ? `${packName} ${version}` : packName;
const defaultName = isRelease
    ? `${baseStem}.zip`
    : `${baseStem}-${branch}-${hash}.zip`;
const outPath = outIdx !== -1 && args[outIdx + 1]
    ? path.resolve(ROOT, args[outIdx + 1])
    : path.join(ROOT, 'build', defaultName);

const files = [];
for (const f of INCLUDE_ROOT_FILES) {
    const full = path.join(ROOT, f);
    if (fs.existsSync(full)) files.push(full);
}
for (const d of INCLUDE_DIRS) {
    const full = path.join(ROOT, d);
    if (fs.existsSync(full)) files.push(...walkFiles(full));
}
files.sort();

// Safety guard: catch stray temporary/backup files inside shaders/ before shipping a release zip
const suspiciousFiles = files
    .map((f) => path.relative(ROOT, f).replace(/\\/g, '/'))
    .filter((rel) => rel.startsWith('shaders/') && /\.(bak|tmp|orig|swp|rej)$/i.test(rel) || /~$/.test(rel));
if (suspiciousFiles.length > 0 && !forcePack) {
    console.error(`[GUARD] Refusing to package temporary/backup file(s) inside shaders/: ${suspiciousFiles.join(', ')}`);
    console.error('  Remove them or pass --force if intentional.');
    process.exit(1);
}
try {
    const untracked = execSync('git status --porcelain -- shaders/', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
        .split(/\r?\n/)
        .filter((l) => l.startsWith('?? '))
        .map((l) => l.slice(3).trim());
    if (untracked.length > 0) {
        console.warn(`[WARN] Untracked file(s) inside shaders/ will be included in the zip (${untracked.length}): ${untracked.slice(0, 6).join(', ')}${untracked.length > 6 ? '...' : ''}`);
    }
} catch { /* ignore if not a git repo */ }

const includedRelSet = new Set(files.map((f) => path.relative(ROOT, f).replace(/\\/g, '/')));
const allRewrites = [];
const entries = files.map((f) => {
    const name = path.relative(ROOT, f).replace(/\\/g, '/');
    if (name.endsWith('.md') && !name.includes('/')) {
        const raw = fs.readFileSync(f, 'utf8');
        const { text, rewrites } = rewriteExcludedLinks(raw, name, includedRelSet, repoUrl, repoBranch);
        for (const r of rewrites) allRewrites.push({ file: name, ...r });
        return { name, data: Buffer.from(text, 'utf8') };
    }
    return { name, data: fs.readFileSync(f) };
});

if (dryRun) {
    console.log(`[DRY RUN] Target zip: ${path.relative(ROOT, outPath).replace(/\\/g, '/')}`);
    console.log(`Files to include (${files.length}):`);
    console.log(`  Root files: ${files.filter((f) => path.dirname(f) === ROOT).map((f) => path.basename(f)).join(', ')}`);
    console.log(`  shaders/ files: ${files.filter((f) => f.startsWith(SHADERS_DIR)).length}`);
    if (allRewrites.length > 0) {
        console.log(`Rewritten external doc links in packaged Markdown (${allRewrites.length}):`);
        for (const r of allRewrites) {
            console.log(`  - ${r.file}: ${r.from} -> ${r.to}`);
        }
    }
    process.exit(0);
}

fs.mkdirSync(path.dirname(outPath), { recursive: true });
const zipBuf = createZip(entries);
fs.writeFileSync(outPath, zipBuf);
console.log(`Packaged ${entries.length} files -> ${path.relative(ROOT, outPath).replace(/\\/g, '/')} (${(zipBuf.length / 1024).toFixed(1)} KiB)${allRewrites.length ? ` | rewrote ${allRewrites.length} doc link(s) to ${repoUrl}` : ''}`);
