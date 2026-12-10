#!/usr/bin/env node
/**
 * Super Duper Vanilla — Clean Release Zip Packager
 * Adapted from Shadesmith's ProcessAndZip.kt using zero external dependencies.
 *
 * Usage:
 *   node tools/package-release.mjs --dry-run
 *   node tools/package-release.mjs                  # build/Super Duper Vanilla v1.3.9.h3-<branch>-<hash>.zip
 *   node tools/package-release.mjs --release        # build/Super Duper Vanilla v1.3.9.h3.zip
 *   node tools/package-release.mjs --out path.zip
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execSync } from 'node:child_process';

const ROOT = process.cwd();
const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const isRelease = args.includes('--release');
const outIdx = args.indexOf('--out');

// Shipping files & directories (strictly excludes .git, .docs, .agents, AGENTS.md, tools, build)
const INCLUDE_ROOT_FILES = ['LICENSE', 'README.md', 'CONTRIBUTORS.md', 'TRANSLATORS.md'];
const INCLUDE_DIRS = ['shaders'];

function getVersion() {
    const lang = fs.readFileSync(path.join(SHADERS_DIR, 'lang/en_US.lang'), 'utf8');
    const m = lang.match(/^\s*screen\.DEBUG\s*=\s*Super Duper Vanilla\s+(v[^\r\n]+)/m);
    return m ? m[1].trim() : 'dev';
}

function getGitMeta() {
    try {
        const branch = execSync('git rev-parse --abbrev-ref HEAD', { encoding: 'utf8' }).trim().replace(/[^\w.-]+/g, '-');
        const hash = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
        return { branch, hash };
    } catch {
        return { branch: 'local', hash: 'nogit' };
    }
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

const SHADERS_DIR = path.join(ROOT, 'shaders');
const version = getVersion();
const { branch, hash } = getGitMeta();
const defaultName = isRelease
    ? `Super Duper Vanilla ${version}.zip`
    : `Super Duper Vanilla ${version}-${branch}-${hash}.zip`;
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

if (dryRun) {
    console.log(`[DRY RUN] Target zip: ${path.relative(ROOT, outPath).replace(/\\/g, '/')}`);
    console.log(`Files to include (${files.length}):`);
    console.log(`  Root files: ${files.filter((f) => path.dirname(f) === ROOT).map((f) => path.basename(f)).join(', ')}`);
    console.log(`  shaders/ files: ${files.filter((f) => f.startsWith(SHADERS_DIR)).length}`);
    process.exit(0);
}

const entries = files.map((f) => ({
    name: path.relative(ROOT, f).replace(/\\/g, '/'),
    data: fs.readFileSync(f),
}));

fs.mkdirSync(path.dirname(outPath), { recursive: true });
const zipBuf = createZip(entries);
fs.writeFileSync(outPath, zipBuf);
console.log(`Packaged ${entries.length} files -> ${path.relative(ROOT, outPath).replace(/\\/g, '/')} (${(zipBuf.length / 1024).toFixed(1)} KiB)`);
