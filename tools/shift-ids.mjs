#!/usr/bin/env node
/**
 * Super Duper Vanilla (and any Iris shaderpack) — Block & Entity ID Shifter / Inserter
 *
 * Inspects, shifts, and inserts IDs in block.properties or entity.properties while
 * atomically updating all matching GLSL comparisons across shaders/ and warning on
 * range checks or doc references.
 *
 * Safe dry-run by default! Pass --apply to modify files.
 *
 * Examples:
 *   # List defined IDs and free gaps inside a range
 *   node tools/shift-ids.mjs --list --range 12500..12599
 *
 *   # Open 2 ID slots at 12505 (shifts 12505..12599 -> 12507..12601) and insert a new block ID
 *   node tools/shift-ids.mjs --at 12505 --count 2 --to 12599 --create "minecraft:calibrated_sculk_sensor" --comment "New material"
 *
 *   # Shift a single ID or a range by a signed delta (e.g. close a gap with --by -1)
 *   node tools/shift-ids.mjs --from 12506 --to 12521 --by -1
 *
 *   # Same for entity.properties:
 *   node tools/shift-ids.mjs --type entity --at 20101 --count 1 --to 20199
 */

import fs from 'node:fs';
import path from 'node:path';
import { parseArgs, loadPackConfig } from './lib/pack-config.mjs';

const MAX_ID = 32767;
const { flags } = parseArgs(process.argv.slice(2));

if (flags.help || flags.h) {
    console.log(`Usage:
  node tools/shift-ids.mjs [--type block|entity] [mode] [options]

Inspection modes:
  --list [--range A..B]        List defined IDs (and gaps) in block.properties / entity.properties
  --find-gap A..B [--count N]  Find the first free gap of N consecutive IDs inside A..B

Insert / Shift / Delete modes (safe dry-run by default; pass --apply to write):
  --at <ID> --count <N> [--to <MAX_ID>]  Open N slot(s) starting at ID by shifting [ID..MAX_ID] by +N
    --create "<block_list>"              Insert a new entry at --at (e.g. "minecraft:copper_bulb")
    --comment "<text>"                   Optional ## comment header above the inserted ID
  --from <A> [--to <B>] --by <delta>     Shift every defined ID in [A..B] by signed delta (+N or -N)
  --delete <ID> [--force]                Delete an ID entry (blocks if GLSL still references it unless --force)

Options:
  --type block|entity          Target block.properties (default) or entity.properties
  --apply                      Write changes to disk (omit for dry-run)
  --force                      Allow --delete even if GLSL still references the ID
  --shaders-dir <dir>          Override shaders directory (default: shaders)`);
    process.exit(0);
}

const idType = String(flags.type || 'block').toLowerCase();
if (idType !== 'block' && idType !== 'entity') {
    console.error('Error: --type must be "block" or "entity".');
    process.exit(1);
}

const apply = Boolean(flags.apply);
const force = Boolean(flags.force);
const cfg = loadPackConfig(process.cwd(), flags);
const propFile = path.join(cfg.shadersDir, `${idType}.properties`);
const otherType = idType === 'block' ? 'entity' : 'block';
const otherPropFile = path.join(cfg.shadersDir, `${otherType}.properties`);
if (!fs.existsSync(propFile)) {
    console.error(`Error: ${propFile} not found.`);
    process.exit(1);
}

const propRaw = fs.readFileSync(propFile, 'utf8');
const propEol = propRaw.includes('\r\n') ? '\r\n' : '\n';
const propLines = propRaw.split(/\r?\n/);

// Parse all defined IDs with line indices (+ sibling file IDs to prevent block/entity iPBR clashes)
const definedIds = new Map(); // id -> lineIdx
const existingTokens = new Map(); // token -> id
const defRx = new RegExp(`^([ \\t]*)(${idType})\\.(\\d+)(\\s*=.*)$`);
for (let i = 0; i < propLines.length; i++) {
    const m = propLines[i].match(defRx);
    if (!m) continue;
    const id = Number(m[3]);
    definedIds.set(id, i);
}
const unwrappedSelf = propRaw.replace(/\\\r?\n/g, ' ');
for (const line of unwrappedSelf.split(/\r?\n/)) {
    const m = line.match(new RegExp(`^\\s*${idType}\\.(\\d+)\\s*=\\s*(.+)$`));
    if (!m) continue;
    const id = Number(m[1]);
    for (const tok of m[2].trim().split(/\s+/).filter(Boolean)) existingTokens.set(tok, id);
}

const otherIds = new Set();
if (fs.existsSync(otherPropFile)) {
    const otherRaw = fs.readFileSync(otherPropFile, 'utf8');
    const otherRx = new RegExp(`^\\s*${otherType}\\.(\\d+)\\s*=`, 'gm');
    for (const m of otherRaw.matchAll(otherRx)) otherIds.add(Number(m[1]));
}
const sortedIds = [...definedIds.keys()].sort((a, b) => a - b);

function parseRange(str) {
    const m = String(str).match(/^(\d+)\.\.(\d+)$/);
    if (!m) {
        console.error(`Error: Invalid range "${str}". Expected format: START..END (e.g. 12500..12599).`);
        process.exit(1);
    }
    return [Number(m[1]), Number(m[2])];
}

// Mode: --list
if (flags.list) {
    const [lo, hi] = flags.range ? parseRange(flags.range) : [0, MAX_ID];
    const inRange = sortedIds.filter((id) => id >= lo && id <= hi);
    console.log(`${idType}.properties IDs in [${lo}..${hi}]: ${inRange.length} defined`);
    for (const id of inRange) {
        const line = propLines[definedIds.get(id)].trim();
        const preview = line.length > 96 ? `${line.slice(0, 93)}...` : line;
        console.log(`  ${String(id).padStart(5)} (L${definedIds.get(id) + 1}): ${preview}`);
    }
    process.exit(0);
}

// Mode: --find-gap
if (flags['find-gap']) {
    const [lo, hi] = parseRange(flags['find-gap']);
    const need = Number(flags.count ?? 1);
    let runStart = null;
    let runLen = 0;
    for (let id = lo; id <= hi; id++) {
        if (!definedIds.has(id) && !otherIds.has(id)) {
            if (runStart === null) runStart = id;
            runLen++;
            if (runLen >= need) {
                console.log(`First free gap of ${need} ID(s) in [${lo}..${hi}]: ${runStart}${need > 1 ? `..${runStart + need - 1}` : ''}`);
                process.exit(0);
            }
        } else {
            runStart = null;
            runLen = 0;
        }
    }
    console.log(`No contiguous gap of ${need} free ID(s) found in [${lo}..${hi}].`);
    process.exit(1);
}

function walkGlsl(dir) {
    const out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) out.push(...walkGlsl(full));
        else if (/\.(glsl|vsh|fsh|csh|gsh)$/i.test(entry.name)) out.push(full);
    }
    return out;
}

// Mode: --delete <ID>
if (flags.delete !== undefined) {
    const delId = Number(flags.delete);
    const force = Boolean(flags.force);
    if (!Number.isInteger(delId) || delId < 0 || delId > MAX_ID) {
        console.error(`Error: --delete expects a valid integer ID in [0..${MAX_ID}].`);
        process.exit(1);
    }
    if (!definedIds.has(delId)) {
        console.error(`[GUARD] ${idType}.${delId} does not exist in shaders/${idType}.properties.`);
        process.exit(1);
    }

    // Scan GLSL for active references before deleting
    const varNames = idType === 'block'
        ? 'id|blockId|blockEntityId|mc_Entity\\.x|customId'
        : 'id|entityId';
    const refRx = new RegExp(`(?:\\b(?:${varNames})\\s*(?:==|!=|>=|<=|>|<)\\s*${delId}\\b|\\bcase\\s+${delId}\\s*:)`);
    const glslHits = [];
    for (const file of walkGlsl(cfg.shadersDir)) {
        const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
        for (let i = 0; i < lines.length; i++) {
            const codePart = lines[i].split('//')[0];
            if (refRx.test(codePart)) {
                glslHits.push(`${path.relative(cfg.rootDir, file).replace(/\\/g, '/')}:${i + 1} (${lines[i].trim().slice(0, 90)})`);
            }
        }
    }

    if (glslHits.length > 0 && !force) {
        console.error(`[GUARD] Refusing to delete ${idType}.${delId} — still referenced in GLSL (${glslHits.length} hit(s)):`);
        for (const h of glslHits) console.error(`  - ${h}`);
        console.error('Remove those GLSL checks first, or re-run with --force to delete anyway.');
        process.exit(1);
    }

    // Locate the full multi-line block entry (plus optional preceding ## comment header)
    const startLine = definedIds.get(delId);
    let blockStart = startLine;
    if (blockStart > 0 && /^\s*##/.test(propLines[blockStart - 1])) {
        blockStart--;
    }
    let blockEnd = startLine;
    while (blockEnd < propLines.length - 1 && /\\\s*$/.test(propLines[blockEnd])) {
        blockEnd++;
    }
    // Also remove one trailing blank line right after the deleted entry if present
    let removeEnd = blockEnd;
    if (removeEnd + 1 < propLines.length && propLines[removeEnd + 1].trim() === '') {
        removeEnd++;
    }

    const removedCount = removeEnd - blockStart + 1;
    console.log(`Mode: ${apply ? 'APPLY' : 'DRY RUN'} | Delete ${idType}.${delId} from shaders/${idType}.properties`);
    console.log(`  Removing lines ${blockStart + 1}..${removeEnd + 1} (${removedCount} line(s))`);
    if (glslHits.length > 0) {
        console.log(`\n  [WARN] --force used despite ${glslHits.length} GLSL reference(s):`);
        for (const h of glslHits) console.log(`    - ${h}`);
    }

    const ipbrPath = path.join(cfg.rootDir, '.docs', 'IPBR.md');
    if (fs.existsSync(ipbrPath) && new RegExp(`\\b${delId}\\b`).test(fs.readFileSync(ipbrPath, 'utf8'))) {
        console.log('\n=== Docs Reminder (not auto-edited) ===');
        console.log(`  - .docs/IPBR.md references ${delId}`);
    }

    if (apply) {
        const nextLines = [...propLines.slice(0, blockStart), ...propLines.slice(removeEnd + 1)];
        fs.writeFileSync(propFile, nextLines.join(propEol), 'utf8');
        console.log(`\nDeleted ${idType}.${delId}! Run "node tools/validate-pack.mjs" to verify.`);
    } else {
        console.log('\n[DRY RUN] No files were modified. Re-run with --apply to delete.');
    }
    process.exit(0);
}

// Compute shift plan (--at or --from/--by)
let shiftFrom = null;
let shiftTo = MAX_ID;
let delta = 0;
let insertAt = null;
let insertCount = 0;

if (flags.at !== undefined) {
    insertAt = Number(flags.at);
    insertCount = Number(flags.count ?? 1);
    shiftFrom = insertAt;
    shiftTo = flags.to !== undefined ? Number(flags.to) : MAX_ID;
    delta = insertCount;
    if (!Number.isInteger(insertAt) || !Number.isInteger(insertCount) || insertCount < 1) {
        console.error('Error: --at must be an integer ID and --count must be >= 1.');
        process.exit(1);
    }
} else if (flags.from !== undefined && flags.by !== undefined) {
    shiftFrom = Number(flags.from);
    shiftTo = flags.to !== undefined ? Number(flags.to) : MAX_ID;
    delta = Number(flags.by);
    if (!Number.isInteger(shiftFrom) || !Number.isInteger(delta) || delta === 0) {
        console.error('Error: --from must be an integer and --by must be a non-zero integer.');
        process.exit(1);
    }
} else {
    console.error('Error: Specify --list, --find-gap, (--at ID --count N), or (--from A --by delta). Use --help for examples.');
    process.exit(1);
}

const toShift = sortedIds.filter((id) => id >= shiftFrom && id <= shiftTo);
const shiftingSet = new Set(toShift);
const idMap = new Map(); // oldId -> newId

for (const oldId of toShift) {
    const newId = oldId + delta;
    if (newId < 0 || newId > MAX_ID) {
        console.error(`[GUARD] Shifting ${idType}.${oldId} by ${delta} lands at ${newId}, outside [0..${MAX_ID}].`);
        process.exit(1);
    }
    if (definedIds.has(newId) && !shiftingSet.has(newId)) {
        console.error(`[GUARD] Collision! ${idType}.${oldId} -> ${idType}.${newId} would overwrite unshifted ${idType}.${newId}. (Try adjusting --to or --by.)`);
        process.exit(1);
    }
    if (otherIds.has(newId)) {
        console.error(`[GUARD] Cross-file iPBR clash! ${idType}.${oldId} -> ${idType}.${newId} collides with ${otherType}.${newId} in shaders/${otherType}.properties.`);
        process.exit(1);
    }
    idMap.set(oldId, newId);
}

// Guards on inserted --at slot(s) and --create tokens
if (insertAt !== null) {
    for (let k = 0; k < insertCount; k++) {
        const slot = insertAt + k;
        if (otherIds.has(slot)) {
            console.error(`[GUARD] Cross-file iPBR clash! Target ${idType}.${slot} already exists as ${otherType}.${slot} in shaders/${otherType}.properties.`);
            process.exit(1);
        }
    }
}
if (flags.create !== undefined && insertAt !== null) {
    const newToks = String(flags.create).trim().split(/\s+/).filter(Boolean);
    for (const tok of newToks) {
        if (existingTokens.has(tok) && !force) {
            console.error(`[GUARD] Duplicate entry: "${tok}" is already mapped to ${idType}.${existingTokens.get(tok)} in shaders/${idType}.properties (pass --force to override).`);
            process.exit(1);
        }
        if (idType === 'block' && insertAt >= 12600 && insertAt <= 13399 && tok.startsWith('#') && !force) {
            console.error(`[GUARD] Block tag "${tok}" is forbidden in complex per-pixel range 12600..13399 (tags are for simple materials only; pass --force to override).`);
            process.exit(1);
        }
    }
}

console.log(`Mode: ${apply ? 'APPLY' : 'DRY RUN'} | Target: ${idType}.properties | Shift [${shiftFrom}..${shiftTo}] by ${delta > 0 ? '+' + delta : delta}`);
if (toShift.length > 0) {
    console.log(`\n=== Planned ID Shifts (${toShift.length} ID(s)) ===`);
    for (const oldId of toShift) {
        console.log(`  ${idType}.${oldId} -> ${idType}.${idMap.get(oldId)}`);
    }
} else {
    console.log('\n=== Planned ID Shifts: none (target slot is already free) ===');
}

// 1. Atomically rewrite block.properties / entity.properties (and optionally insert --create)
const updatedPropLines = propLines.map((line) => {
    const m = line.match(defRx);
    if (!m) return line;
    const oldId = Number(m[3]);
    if (!idMap.has(oldId)) return line;
    return `${m[1]}${m[2]}.${idMap.get(oldId)}${m[4]}`;
});

if (flags.create !== undefined && insertAt !== null) {
    const blockList = String(flags.create).trim();
    const commentText = flags.comment ? String(flags.comment).trim() : null;
    // Find insertion point right before the first shifted line (or first line with ID > insertAt)
    let insertLineIdx = updatedPropLines.length;
    let indent = '    ';
    for (let i = 0; i < updatedPropLines.length; i++) {
        const m = updatedPropLines[i].match(defRx);
        if (!m) continue;
        if (Number(m[3]) > insertAt) {
            insertLineIdx = i;
            indent = m[1] || '    ';
            // Step back above an immediately preceding ## comment if present
            if (insertLineIdx > 0 && /^\s*##/.test(updatedPropLines[insertLineIdx - 1])) {
                insertLineIdx--;
            }
            break;
        }
    }
    const newLines = [];
    if (commentText) newLines.push(`${indent}## ${commentText}`);
    newLines.push(`${indent}${idType}.${insertAt} = ${blockList}`, '');
    updatedPropLines.splice(insertLineIdx, 0, ...newLines);
    console.log(`\n=== Insert New Entry ===`);
    console.log(`  ${apply ? 'Inserted' : 'Would insert'} ${idType}.${insertAt} = ${blockList} at line ${insertLineIdx + 1}`);
}

if (apply && (idMap.size > 0 || flags.create !== undefined)) {
    fs.writeFileSync(propFile, updatedPropLines.join(propEol), 'utf8');
}

// 2. Atomically rewrite GLSL ID comparisons across shaders/
if (idMap.size > 0) {
    const varNames = idType === 'block'
        ? 'id|blockId|blockEntityId|mc_Entity\\.x|customId'
        : 'id|entityId';
    const cmpRx = new RegExp(`(\\b(?:${varNames})\\s*(==|!=|>=|<=|>|<)\\s*)(\\d+)\\b`, 'g');
    const caseRx = /(\bcase\s+)(\d+)(\s*:)/g;

    const glslFiles = walkGlsl(cfg.shadersDir);
    let totalGlslEdits = 0;
    const rangeWarnings = [];

    console.log('\n=== GLSL Reference Updates ===');
    for (const file of glslFiles) {
        const raw = fs.readFileSync(file, 'utf8');
        const eol = raw.includes('\r\n') ? '\r\n' : '\n';
        const lines = raw.split(/\r?\n/);
        let fileEdits = 0;

        const nextLines = lines.map((line, idx) => {
            if (/^\s*\/\//.test(line)) return line; // skip pure single-line comments
            // Separate trailing inline comment so we only rewrite code
            const cmtIdx = line.indexOf('//');
            const codePart = cmtIdx !== -1 ? line.slice(0, cmtIdx) : line;
            const cmtPart = cmtIdx !== -1 ? line.slice(cmtIdx) : '';

            let nextCode = codePart.replace(cmpRx, (full, prefix, op, numStr) => {
                const n = Number(numStr);
                if (!idMap.has(n)) {
                    if (op !== '==' && op !== '!=') {
                        const evalOp = (x) => (op === '>=' ? x >= n : op === '<=' ? x <= n : op === '>' ? x > n : x < n);
                        for (const [oldId, newId] of idMap.entries()) {
                            if (evalOp(oldId) !== evalOp(newId)) {
                                rangeWarnings.push(`${path.relative(cfg.rootDir, file).replace(/\\/g, '/')}:${idx + 1} (${oldId}->${newId} crosses boundary "${op} ${n}")`);
                                break;
                            }
                        }
                    }
                    return full;
                }
                const mapped = idMap.get(n);
                fileEdits++;
                totalGlslEdits++;
                if (op !== '==' && op !== '!=') {
                    rangeWarnings.push(`${path.relative(cfg.rootDir, file).replace(/\\/g, '/')}:${idx + 1} (${op} ${n} -> ${mapped})`);
                }
                return `${prefix}${mapped}`;
            });

            nextCode = nextCode.replace(caseRx, (full, pre, numStr, post) => {
                const n = Number(numStr);
                if (!idMap.has(n)) return full;
                fileEdits++;
                totalGlslEdits++;
                return `${pre}${idMap.get(n)}${post}`;
            });

            return nextCode + cmtPart;
        });

        if (fileEdits > 0) {
            console.log(`  ${apply ? '[UPDATED]' : '[PLAN]   '} ${path.relative(cfg.rootDir, file).replace(/\\/g, '/')} (${fileEdits} ref(s))`);
            if (apply) fs.writeFileSync(file, nextLines.join(eol), 'utf8');
        }
    }
    if (totalGlslEdits === 0) console.log('  No GLSL references matched the shifted IDs.');

    if (rangeWarnings.length > 0) {
        console.log('\n=== [RANGE-CHECK] Verify inequality boundaries manually ===');
        for (const w of rangeWarnings) console.log(`  - ${w}`);
    }

    // 3. Docs reminder
    const docTargets = [
        path.join(cfg.rootDir, 'DOCUMENTATION.md'),
        path.join(cfg.rootDir, '.docs', 'IPBR.md'),
    ].filter((p) => fs.existsSync(p));
    const docIdRx = new RegExp(`\\b(${[...idMap.keys()].join('|')})\\b`, 'g');
    const docHits = [];
    for (const df of docTargets) {
        const matches = fs.readFileSync(df, 'utf8').match(docIdRx);
        if (matches && matches.length > 0) {
            docHits.push(`${path.relative(cfg.rootDir, df).replace(/\\/g, '/')} (${matches.length} ref(s))`);
        }
    }
    if (docHits.length > 0) {
        console.log('\n=== Docs Reminder (not auto-edited) ===');
        for (const h of docHits) console.log(`  - ${h}`);
    }
}

if (!apply) {
    console.log('\n[DRY RUN] No files were modified. Re-run with --apply to execute.');
} else {
    console.log('\nDone! Run "node tools/validate-pack.mjs" to verify all IDs and GLSL references.');
}
