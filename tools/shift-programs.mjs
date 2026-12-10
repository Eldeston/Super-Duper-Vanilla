#!/usr/bin/env node
/**
 * Super Duper Vanilla (and any Iris shaderpack) — Program Shifter & Slot Inserter
 *
 * Shifts numbered Iris passes (composite, deferred, prepare, begin, setup, shadowcomp)
 * forward or backward to insert new passes at the beginning, middle, or end—or close gaps—
 * while atomically updating wrappers, main/ files, #define/#include directives, and shaders.properties.
 *
 * Safe dry-run by default! Pass --apply to modify files.
 *
 * Examples:
 *   # Insert 2 new composite passes at the BEGINNING (shifts composite..composite14 -> composite2..composite16)
 *   node tools/shift-programs.mjs --stage composite --at 0 --count 2 --create
 *
 *   # Insert 2 new composite passes in the MIDDLE at composite4 (shifts composite4..14 -> composite6..16)
 *   node tools/shift-programs.mjs --stage composite --at 4 --count 2 --create
 *
 *   # Append 2 new composite passes at the END (creates composite15, composite16; no shifts)
 *   node tools/shift-programs.mjs --stage composite --at end --count 2 --create
 *
 *   # Close a 1-pass gap by shifting composite6..14 down by 1 -> composite5..13
 *   node tools/shift-programs.mjs --stage composite --from 6 --by -1
 *
 *   # Works on any Iris pack with custom GLSL version or flat layout:
 *   node tools/shift-programs.mjs --stage composite --at 2 --count 2 --create --glsl "460 compatibility" --stages csh
 */

import fs from 'node:fs';
import path from 'node:path';
import {
    NUMBERED_STAGES,
    parseArgs,
    loadPackConfig,
    formatPassName,
    parsePassStem,
    getMainIncludePath,
    renderWrapperSource,
    renderMainSource,
    renderFlatStageSource,
    resolveGlslForProgram,
} from './lib/pack-config.mjs';

const { flags } = parseArgs(process.argv.slice(2));

if (flags.help || flags.h) {
    console.log(`Usage:
  node tools/shift-programs.mjs --stage <composite|deferred|prepare|begin|setup|shadowcomp> [options]

Insert mode (shift forward and open N empty slots):
  --at <0|N|end>       Slot index to insert at (0 = beginning, N = middle, end = append after last)
  --count <N>          Number of slots to open / insert (default: 1)
  --create             Also scaffold clean shader files for the newly opened slot(s)

Range shift mode (positive or negative delta):
  --from <N>           Lowest pass index to shift
  --to <M>             Optional highest pass index to shift (inclusive)
  --by <delta>         Signed shift amount (e.g. +2 or -1)

Options:
  --apply              Actually write/rename files (omit for safe dry-run)
  --glsl "<ver>"       Override GLSL version for --create (e.g. "330 compatibility", "460 core")
  --stages <exts>      Comma-separated extensions for --create (default: vsh,fsh; e.g. csh)
  --rendertargets <r>  RENDERTARGETS list for created fragment passes (default: 0)
  --layout <mode>      Override layout: wrapper-main | flat
  --shaders-dir <dir>  Override shaders directory (default: shaders)
  --force-glsl         Bypass built-in Iris/pack stage GLSL overrides`);
    process.exit(0);
}

const stage = String(flags.stage || 'composite').toLowerCase();
if (!NUMBERED_STAGES.has(stage)) {
    console.error(`Error: Unsupported stage "${stage}". Expected one of: ${[...NUMBERED_STAGES].join(', ')}`);
    process.exit(1);
}

const apply = Boolean(flags.apply);
const createNew = Boolean(flags.create);
const cfg = loadPackConfig(process.cwd(), flags);
const createStages = String(flags.stages || 'vsh,fsh').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const renderTargets = String(flags.rendertargets || '0');

// Locate target directories that contain stage files
const wrapperDirs = cfg.worldDirs.length > 0
    ? cfg.worldDirs.map((w) => path.join(cfg.shadersDir, w))
    : [cfg.shadersDir];

const scanDir = cfg.worldDirs.length > 0
    ? path.join(cfg.shadersDir, cfg.referenceWorld)
    : cfg.shadersDir;

// Discover all existing pass indices in this stage
const discovered = new Map(); // index -> Set of { suffix, ext }
for (const file of fs.readdirSync(scanDir)) {
    const ext = path.extname(file).slice(1).toLowerCase();
    if (!['vsh', 'fsh', 'gsh', 'tcs', 'tes', 'csh'].includes(ext)) continue;
    const stem = path.basename(file, path.extname(file));
    const parsed = parsePassStem(stage, stem);
    if (!parsed) continue;
    if (!discovered.has(parsed.index)) discovered.set(parsed.index, []);
    discovered.get(parsed.index).push({ suffix: parsed.suffix, ext });
}

const existingIndices = [...discovered.keys()].sort((a, b) => a - b);
const maxExisting = existingIndices.length > 0 ? existingIndices[existingIndices.length - 1] : -1;

let shiftFrom = null;
let shiftTo = Infinity;
let delta = 0;
let newSlotIndices = [];

if (flags.at !== undefined) {
    const count = Number(flags.count ?? 1);
    if (!Number.isInteger(count) || count < 1) {
        console.error('Error: --count must be a positive integer.');
        process.exit(1);
    }
    if (String(flags.at).toLowerCase() === 'end') {
        const start = maxExisting + 1;
        for (let i = 0; i < count; i++) newSlotIndices.push(start + i);
        delta = 0;
    } else {
        const at = Number(flags.at);
        if (!Number.isInteger(at) || at < 0) {
            console.error('Error: --at must be a non-negative integer (0 = beginning) or "end".');
            process.exit(1);
        }
        shiftFrom = at;
        delta = count;
        for (let i = 0; i < count; i++) newSlotIndices.push(at + i);
    }
} else if (flags.from !== undefined && flags.by !== undefined) {
    shiftFrom = Number(flags.from);
    shiftTo = flags.to !== undefined ? Number(flags.to) : Infinity;
    delta = Number(flags.by);
    if (!Number.isInteger(shiftFrom) || !Number.isInteger(delta) || delta === 0) {
        console.error('Error: --from must be an integer and --by must be a non-zero integer.');
        process.exit(1);
    }
} else {
    console.error('Error: Specify either (--at <0|N|end> [--count N]) or (--from N --by delta). Use --help for examples.');
    process.exit(1);
}

// Compute ordered shift plan (descending for delta > 0, ascending for delta < 0 to prevent collisions)
const toShift = delta === 0
    ? []
    : existingIndices
        .filter((idx) => idx >= shiftFrom && idx <= shiftTo)
        .sort((a, b) => (delta > 0 ? b - a : a - b));

// Validate target slots don't collide with unshifted passes or fall out of [0..99]
const shiftingSet = new Set(toShift);
const renameMap = new Map(); // oldName -> newName
for (const oldIdx of toShift) {
    const newIdx = oldIdx + delta;
    if (newIdx < 0 || newIdx > 99) {
        console.error(`Error: Shifting ${formatPassName(stage, oldIdx)} by ${delta} lands at invalid index ${newIdx} (Iris allows 0..99).`);
        process.exit(1);
    }
    if (discovered.has(newIdx) && !shiftingSet.has(newIdx)) {
        console.error(`Error: Collision! ${formatPassName(stage, oldIdx)} -> ${formatPassName(stage, newIdx)} would overwrite unshifted pass ${formatPassName(stage, newIdx)}.`);
        process.exit(1);
    }
    const entries = discovered.get(oldIdx);
    const suffixes = new Set(entries.map((e) => e.suffix));
    for (const sfx of suffixes) {
        renameMap.set(formatPassName(stage, oldIdx, sfx), formatPassName(stage, newIdx, sfx));
    }
}

console.log(`Mode: ${apply ? 'APPLY' : 'DRY RUN'} | Pack: ${cfg.shadersDirName} (${cfg.layout}, GLSL ${cfg.glslVersion})`);
console.log(`Stage: ${stage} | Existing passes: ${existingIndices.length > 0 ? existingIndices.map((i) => formatPassName(stage, i)).join(', ') : '(none)'}`);

if (toShift.length > 0) {
    console.log(`\n=== Planned Shifts (${toShift.length} pass slot(s), delta ${delta > 0 ? '+' + delta : delta}) ===`);
    for (const oldIdx of toShift) {
        console.log(`  ${formatPassName(stage, oldIdx)} -> ${formatPassName(stage, oldIdx + delta)}`);
    }
} else {
    console.log('\n=== Planned Shifts: none ===');
}

// 1. Perform file renames & internal #define / #include rewrites
const stageMacroUpper = stage.toUpperCase();
let fileOps = 0;

function rewriteWrapperContent(text, oldIdx, newIdx, oldName, newName) {
    let out = text.replace(
        new RegExp(`(^#define\\s+${stageMacroUpper}\\s+)${oldIdx}\\b`, 'm'),
        `$1${newIdx}`,
    );
    if (cfg.layout === 'wrapper-main') {
        const oldInc = getMainIncludePath(cfg, oldName);
        const newInc = getMainIncludePath(cfg, newName);
        out = out.split(oldInc).join(newInc);
    }
    return out;
}

for (const oldIdx of toShift) {
    const newIdx = oldIdx + delta;
    const entries = discovered.get(oldIdx);

    // Wrapper / flat files across all world dirs
    for (const dir of wrapperDirs) {
        for (const { suffix, ext } of entries) {
            const oldName = formatPassName(stage, oldIdx, suffix);
            const newName = formatPassName(stage, newIdx, suffix);
            const srcPath = path.join(dir, `${oldName}.${ext}`);
            const dstPath = path.join(dir, `${newName}.${ext}`);
            if (!fs.existsSync(srcPath)) continue;
            fileOps++;
            if (apply) {
                const updated = rewriteWrapperContent(fs.readFileSync(srcPath, 'utf8'), oldIdx, newIdx, oldName, newName);
                fs.writeFileSync(dstPath, updated, 'utf8');
                fs.unlinkSync(srcPath);
            }
        }
    }

    // Main implementation files (wrapper-main layout)
    if (cfg.layout === 'wrapper-main') {
        const suffixes = new Set(entries.map((e) => e.suffix));
        for (const suffix of suffixes) {
            const oldName = formatPassName(stage, oldIdx, suffix);
            const newName = formatPassName(stage, newIdx, suffix);
            const oldMain = path.join(cfg.shadersDir, getMainIncludePath(cfg, oldName).slice(1));
            const newMain = path.join(cfg.shadersDir, getMainIncludePath(cfg, newName).slice(1));
            if (!fs.existsSync(oldMain)) continue;
            fileOps++;
            if (apply) {
                fs.renameSync(oldMain, newMain);
            }
        }
    }
}

console.log(`  Total shader file rename/update operations: ${fileOps}`);

// 2. Atomically rewrite per-pass shaders.properties keys (skips comments and stage-wide texture.<stage>.* lines!)
const propsPath = path.join(cfg.shadersDir, 'shaders.properties');
let propChanges = 0;
if (renameMap.size > 0 && fs.existsSync(propsPath)) {
    const propsLines = fs.readFileSync(propsPath, 'utf8').split(/\r?\n/);
    const eol = fs.readFileSync(propsPath, 'utf8').includes('\r\n') ? '\r\n' : '\n';
    const keysSorted = [...renameMap.keys()].sort((a, b) => b.length - a.length);
    const tokenRx = new RegExp(`(?<![A-Za-z0-9_])(${keysSorted.join('|')})(?![A-Za-z0-9_])`, 'g');
    const perPassKeyRx = /^\s*(?:program|blend|alphaTest|indirect|scale|flip|bufferObject)\./;

    const updatedLines = propsLines.map((line) => {
        if (!perPassKeyRx.test(line)) return line;
        const eq = line.indexOf('=');
        if (eq === -1) return line;
        const lhs = line.slice(0, eq).replace(tokenRx, (match) => {
            propChanges++;
            return renameMap.get(match);
        });
        return lhs + line.slice(eq);
    });

    if (propChanges > 0) {
        console.log(`\n=== shaders.properties Updates ===`);
        console.log(`  ${apply ? 'Updated' : 'Would update'} ${propChanges} per-pass property key(s) atomically.`);
        if (apply) fs.writeFileSync(propsPath, updatedLines.join(eol), 'utf8');
    }
}

// 3. Optionally scaffold the newly opened pass slots (--create)
if (createNew && newSlotIndices.length > 0) {
    console.log(`\n=== Scaffolding ${newSlotIndices.length} New Pass Slot(s) ===`);
    for (const idx of newSlotIndices) {
        const passName = formatPassName(stage, idx);
        const versionNotes = [];
        for (const ext of createStages) {
            const r = resolveGlslForProgram(cfg, passName, ext);
            versionNotes.push(`${ext}:${r.version}`);
        }
        console.log(`  ${apply ? 'Creating' : 'Would create'} ${passName} (${versionNotes.join(', ')})`);

        if (cfg.layout === 'wrapper-main') {
            const mainPath = path.join(cfg.shadersDir, getMainIncludePath(cfg, passName).slice(1));
            if (apply) {
                fs.mkdirSync(path.dirname(mainPath), { recursive: true });
                fs.writeFileSync(mainPath, renderMainSource(cfg, passName, createStages, renderTargets), 'utf8');
            }
            for (const dir of wrapperDirs) {
                for (const ext of createStages) {
                    const outPath = path.join(dir, `${passName}.${ext}`);
                    if (apply) fs.writeFileSync(outPath, renderWrapperSource(cfg, passName, ext), 'utf8');
                }
            }
        } else {
            for (const dir of wrapperDirs) {
                for (const ext of createStages) {
                    const outPath = path.join(dir, `${passName}.${ext}`);
                    if (apply) fs.writeFileSync(outPath, renderFlatStageSource(cfg, passName, ext, renderTargets), 'utf8');
                }
            }
        }
    }
} else if (newSlotIndices.length > 0) {
    console.log(`\nOpened slot(s): ${newSlotIndices.map((i) => formatPassName(stage, i)).join(', ')} (pass --create to scaffold blank files).`);
}

// 4. Scan docs for pass references that may need updating
const docsDir = path.join(cfg.rootDir, '.docs');
if (renameMap.size > 0 && fs.existsSync(docsDir)) {
    const keysSorted = [...renameMap.keys()].sort((a, b) => b.length - a.length);
    const docRx = new RegExp(`(?<![A-Za-z0-9_])(${keysSorted.join('|')})(?![A-Za-z0-9_])`, 'g');
    const docFiles = [
        path.join(cfg.rootDir, 'DOCUMENTATION.md'),
        ...fs.readdirSync(docsDir).filter((f) => f.endsWith('.md') && f !== 'LEGACY.md').map((f) => path.join(docsDir, f)),
        path.join(docsDir, 'assets', 'buffer-main-bus.svg'),
    ].filter((p) => fs.existsSync(p));

    const affectedDocs = [];
    for (const df of docFiles) {
        const matches = fs.readFileSync(df, 'utf8').match(docRx);
        if (matches && matches.length > 0) {
            affectedDocs.push(`${path.relative(cfg.rootDir, df).replace(/\\/g, '/')} (${matches.length} ref(s))`);
        }
    }
    if (affectedDocs.length > 0) {
        console.log('\n=== Docs / SVG Reminder (not auto-edited) ===');
        for (const d of affectedDocs) console.log(`  - ${d}`);
    }
}

if (!apply) {
    console.log('\n[DRY RUN] No files were modified. Re-run with --apply to execute.');
} else {
    console.log('\nDone. Run "node tools/validate-pack.mjs" to verify includes, wrappers, and contracts.');
}
