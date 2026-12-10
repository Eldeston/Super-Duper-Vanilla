#!/usr/bin/env node
/**
 * Super Duper Vanilla (and any Iris shaderpack) — Translator & Localization Toolkit
 *
 * Zero-dependency Node.js CLI for community translators and maintainers:
 *   - --status                          Overview table of all shaders/lang/*.lang files
 *   - --check <locale|all>              Audit missing/obsolete keys, format version, and § color codes
 *   - --init <locale> [--apply]         Scaffold a new locale from en_US.lang
 *   - --sync <locale> [--apply]         Non-destructively sync a locale to en_US.lang's layout & keys
 *   - --export-missing <file>           Export only missing keys for a locale to a small file
 *   - --merge <file> --into <locale>    Merge translated keys from a file back into <locale>.lang
 *   - --clone-dim <locale> ...          Propagate translated per-dimension keys (e.g. DIM0 -> DIMn5)
 *   - --sync-dims <locale|all> ...      Copy translated dim options/values/sub-screens from one dim (default DIM0) to all dims
 *
 * Safe dry-run by default! Pass --apply to write files.
 */

import fs from 'node:fs';
import path from 'node:path';
import { parseArgs, loadPackConfig } from './lib/pack-config.mjs';

const { flags } = parseArgs(process.argv.slice(2));

if (flags.help || flags.h) {
    console.log(`Usage:
  node tools/sync-lang.mjs --status [--source en_US]
  node tools/sync-lang.mjs --audit-source [--limit 30]
  node tools/sync-lang.mjs --check <locale|all|en_US> [--list-missing] [--list-obsolete] [--limit 30]
  node tools/sync-lang.mjs --init <locale> [--no-todo] [--overwrite] [--apply]
  node tools/sync-lang.mjs --sync <locale> [--no-todo] [--prune-obsolete] [--bump-version] [--apply]
  node tools/sync-lang.mjs --auto-upgrade <locale> [--from DIM0] [--overwrite-existing] [--apply]
  node tools/sync-lang.mjs --sync-dims <locale|all> [--from DIM0] [--only-missing] [--apply]
  node tools/sync-lang.mjs --sync <locale> --export-missing <outFile> [--apply]
  node tools/sync-lang.mjs --merge <inFile> --into <locale> [--overwrite-existing] [--apply]
  node tools/sync-lang.mjs --clone-dim <locale> --from DIM0 --to DIMn5 \\
      --from-name "<Src Name>" --to-name "<Dest Name>" \\
      [--from-in "<in Src>"] [--to-in "<in Dest>"] [--overwrite-existing] [--apply]

Options:
  --source <locale>     Reference language file without .lang (default: en_US)
  --apply               Write changes to disk (omit for safe dry-run)
  --no-todo             Do not add "# TODO: translate" markers above inserted English keys
  --prune-obsolete      Drop obsolete keys instead of keeping them commented at EOF
  --bump-version        Force bare "## Language format vX.Y.Z" (strip .i/.b subversion)
  --overwrite           Allow --init to overwrite an existing locale file
  --overwrite-existing  Allow --merge or --clone-dim to replace already-translated keys
  --only-missing        For --sync-dims: only fill missing dim keys instead of overwriting existing ones`);
    process.exit(0);
}

const cfg = loadPackConfig(process.cwd(), flags);
const LANG_DIR = path.join(cfg.shadersDir, 'lang');
if (!fs.existsSync(LANG_DIR)) {
    console.error(`Error: Language directory not found: ${LANG_DIR}`);
    process.exit(1);
}

const apply = Boolean(flags.apply);
const sourceLocale = String(flags.source || 'en_US').replace(/\.lang$/i, '');
const sourcePath = path.join(LANG_DIR, `${sourceLocale}.lang`);
if (!fs.existsSync(sourcePath)) {
    console.error(`Error: Reference language file not found: ${sourcePath}`);
    process.exit(1);
}

function normalizeLocale(name) {
    return String(name).replace(/\.lang$/i, '');
}

function detectEol(text) {
    return text.includes('\r\n') ? '\r\n' : '\n';
}

function parseLangFile(filePath) {
    const raw = fs.readFileSync(filePath, 'utf8');
    const hasBom = raw.charCodeAt(0) === 0xFEFF;
    const clean = hasBom ? raw.slice(1) : raw;
    const eol = detectEol(clean);
    const trailingNewline = /[\r\n]$/.test(clean);
    const lines = clean.split(/\r?\n/);

    let formatVersion = null;
    const entries = new Map(); // key -> { value, line, indent, rawLine, isTodo }
    const todoKeys = new Set();
    const duplicateKeys = [];
    let todoCount = 0;
    let prevWasTodo = false;

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const vm = line.match(/^\s*##\s*Language\s+format\s+(v\d+(?:\.\d+)*(?:\.[ib])?)/i);
        if (vm && !formatVersion) formatVersion = vm[1];
        if (/^\s*#\s*TODO\b/i.test(line)) {
            todoCount++;
            prevWasTodo = true;
            continue;
        }

        const km = line.match(/^([ \t]*)([A-Za-z0-9_.-]+)\s*=(.*)$/);
        if (!km) {
            if (line.trim() !== '') prevWasTodo = false;
            continue;
        }
        const [, indent, key, rawVal] = km;
        const value = rawVal.replace(/^ /, '');
        if (entries.has(key)) duplicateKeys.push({ key, line: i + 1 });
        if (prevWasTodo) todoKeys.add(key);
        entries.set(key, { value, line: i + 1, indent, rawLine: line, isTodo: prevWasTodo });
        prevWasTodo = false;
    }

    return {
        filePath,
        raw: clean,
        hasBom,
        eol,
        trailingNewline,
        lines,
        formatVersion,
        entries,
        todoKeys,
        duplicateKeys,
        todoCount,
    };
}

function extractColorCodes(val) {
    const opens = (val.match(/§[0-9a-f]/gi) || []).map((c) => c.toLowerCase());
    const resets = (val.match(/§r/gi) || []).length;
    return { opens, resets };
}

function computeTargetFormatVersion(sourceVer, missingCount, colorErrCount, forceClean = false) {
    const base = String(sourceVer || 'v1.0.0').replace(/\.[ib]$/i, '');
    if (forceClean) return base;
    if (missingCount > 0) return `${base}.i`;
    if (colorErrCount > 0) return `${base}.b`;
    return base;
}

function countMapColorIssues(srcEntries, mergedMap) {
    let count = 0;
    for (const [key, sEntry] of srcEntries) {
        if (!key.endsWith('.comment')) continue;
        const raw = mergedMap.get(key);
        const val = typeof raw === 'string' ? raw : raw?.value;
        if (!val) continue;
        const sCol = extractColorCodes(sEntry.value);
        const tCol = extractColorCodes(val);
        if (tCol.opens.length !== tCol.resets) { count++; continue; }
        const sSorted = [...sCol.opens].sort().join(',');
        const tSorted = [...tCol.opens].sort().join(',');
        if (sSorted !== tSorted) count++;
    }
    return count;
}

function auditLocale(src, target, localeName) {
    const missing = [];
    const obsolete = [];
    const identical = [];
    const colorIssues = [];

    for (const [key, sEntry] of src.entries) {
        const tEntry = target.entries.get(key);
        // Treat untouched "# TODO: translate" English stubs as still missing/untranslated
        if (!tEntry || (tEntry.isTodo && tEntry.value === sEntry.value)) {
            missing.push(key);
            continue;
        }
        if (tEntry.value === sEntry.value && /[A-Za-z]{3,}/.test(sEntry.value)) {
            identical.push(key);
        }
        if (key.endsWith('.comment')) {
            const sCol = extractColorCodes(sEntry.value);
            const tCol = extractColorCodes(tEntry.value);
            if (tCol.opens.length !== tCol.resets) {
                colorIssues.push({
                    key,
                    line: tEntry.line,
                    reason: `unbalanced § tags (${tCol.opens.length} color vs ${tCol.resets} §r)`,
                });
            }
            // Compare sorted multiset of color tags against en_US.lang
            const sSorted = [...sCol.opens].sort().join(',');
            const tSorted = [...tCol.opens].sort().join(',');
            if (sSorted !== tSorted) {
                colorIssues.push({
                    key,
                    line: tEntry.line,
                    reason: `color tag mismatch vs ${sourceLocale} (expected [${sSorted || 'none'}], found [${tSorted || 'none'}])`,
                });
            }
        }
    }

    for (const key of target.entries.keys()) {
        if (!src.entries.has(key)) obsolete.push(key);
    }

    const total = src.entries.size;
    const present = total - missing.length;
    const pct = total > 0 ? ((present / total) * 100).toFixed(1) : '100.0';

    const srcBaseVer = (src.formatVersion || '').replace(/\.[ib]$/i, '');
    const tgtBaseVer = (target.formatVersion || '').replace(/\.[ib]$/i, '');
    const versionSub = (target.formatVersion || '').match(/\.([ib])$/i)?.[1]?.toLowerCase() || null;

    return {
        locale: localeName,
        formatVersion: target.formatVersion || '(none)',
        versionMatches: !srcBaseVer || target.formatVersion === srcBaseVer,
        schemaMatches: !srcBaseVer || tgtBaseVer === srcBaseVer,
        versionSub,
        total,
        present,
        pct,
        missing,
        obsolete,
        identical,
        colorIssues,
        duplicateKeys: target.duplicateKeys,
        todoCount: target.todoCount,
        hasBom: target.hasBom,
        trailingNewline: target.trailingNewline,
    };
}

function listTargetLocales() {
    return fs.readdirSync(LANG_DIR)
        .filter((f) => f.endsWith('.lang'))
        .map((f) => normalizeLocale(f))
        .filter((l) => l !== sourceLocale)
        .sort();
}

const src = parseLangFile(sourcePath);

/**
 * Audits en_US.lang (the reference lang file) against shaders/shaders.properties
 * to catch stale/orphaned screen.*, option.*, value.*, profile.*, prefix.*, suffix.* keys.
 */
function auditSourceStaleKeys() {
    const propsPath = path.join(cfg.shadersDir, 'shaders.properties');
    if (!fs.existsSync(propsPath)) return [];
    const propsUnwrapped = fs.readFileSync(propsPath, 'utf8').replace(/\\\r?\n/g, ' ');
    const usedScreens = new Set([...propsUnwrapped.matchAll(/^\s*screen\.([A-Za-z0-9_]+)\s*=/gm)].map((m) => m[1]));
    const usedProfiles = new Set([...propsUnwrapped.matchAll(/^\s*profile\.([A-Za-z0-9_]+)\s*=/gm)].map((m) => m[1]));
    const usedOptions = new Set();
    for (const m of propsUnwrapped.matchAll(/^\s*screen(?:\.[A-Za-z0-9_]+)?\s*=\s*(.+)$/gm)) {
        for (const tok of m[1].trim().split(/\s+/)) {
            if (tok && !tok.startsWith('<') && !tok.startsWith('[')) usedOptions.add(tok);
        }
    }
    const stale = [];
    for (const [key, entry] of src.entries) {
        const km = key.match(/^(screen|option|value|profile|prefix|suffix)\.([A-Za-z0-9_.-]+)$/);
        if (!km) continue;
        const [, kind, rest] = km;
        let unused = false;
        if (kind === 'profile') {
            const base = rest.replace(/\.comment$/, '');
            unused = base !== 'comment' && !usedProfiles.has(base);
        } else if (kind === 'screen') {
            unused = !usedScreens.has(rest.replace(/\.comment$/, ''));
        } else if (kind === 'option') {
            unused = !usedOptions.has(rest.replace(/\.comment$/, ''));
        } else if (kind === 'value') {
            unused = !usedOptions.has(rest.split('.')[0]);
        } else if (kind === 'prefix' || kind === 'suffix') {
            unused = !usedOptions.has(rest);
        }
        if (unused) stale.push({ key, line: entry.line });
    }
    return stale;
}

if (flags['audit-source'] || (flags.check && normalizeLocale(flags.check) === sourceLocale)) {
    const stale = auditSourceStaleKeys();
    const limit = Number(flags.limit || 40);
    console.log(`=== Reference Audit: ${sourceLocale}.lang (${src.formatVersion || 'unversioned'}, ${src.entries.size} keys) ===`);
    console.log(`  Stale keys (not in shaders.properties): ${stale.length}`);
    console.log(`  Duplicate keys                        : ${src.duplicateKeys.length}`);
    if (stale.length > 0) {
        console.log('\n  Stale keys:');
        for (const s of stale.slice(0, limit)) console.log(`    - ${sourceLocale}.lang:${s.line} ${s.key}`);
        if (stale.length > limit) console.log(`    ... and ${stale.length - limit} more`);
    }
    if (src.duplicateKeys.length > 0) {
        console.log('\n  Duplicate keys:');
        for (const d of src.duplicateKeys.slice(0, limit)) console.log(`    - ${sourceLocale}.lang:${d.line} ${d.key}`);
    }
    process.exit(stale.length > 0 || src.duplicateKeys.length > 0 ? 1 : 0);
}

// ============================================================================
// MODE 1: --init <locale>
// ============================================================================
if (flags.init) {
    const locale = normalizeLocale(flags.init);
    if (!/^[a-z]{2,3}_[A-Za-z0-9]{2,4}$/.test(locale)) {
        console.warn(`[WARN] Locale "${locale}" does not follow standard Minecraft ll_CC naming (e.g. es_ES, fr_FR, ja_JP).`);
    }
    if (locale === sourceLocale) {
        console.error(`[GUARD] Cannot --init over the reference locale (${sourceLocale}).`);
        process.exit(1);
    }
    const destPath = path.join(LANG_DIR, `${locale}.lang`);
    if (fs.existsSync(destPath) && !flags.overwrite) {
        console.error(`[GUARD] ${path.relative(cfg.rootDir, destPath).replace(/\\/g, '/')} already exists (use --sync ${locale} to update it, or --overwrite to replace).`);
        process.exit(1);
    }

    const addTodo = !flags['no-todo'];
    const initVer = computeTargetFormatVersion(src.formatVersion, src.entries.size, 0, Boolean(flags['bump-version']));
    const outLines = [];
    let verWritten = false;
    for (const line of src.lines) {
        if (!verWritten && /^\s*##\s*Language\s+format\s+v\d+(?:\.\d+)*(?:\.[ib])?/i.test(line)) {
            outLines.push(`## Language format ${initVer}`);
            verWritten = true;
            continue;
        }
        const km = line.match(/^([ \t]*)([A-Za-z0-9_.-]+)\s*=(.*)$/);
        if (km && addTodo) {
            outLines.push(`${km[1]}# TODO: translate`);
        }
        outLines.push(line);
    }
    const content = outLines.join(src.eol).replace(/[\r\n]+$/, '') + (cfg.trailingNewline ? src.eol : '');

    console.log(`Mode: ${apply ? 'APPLY' : 'DRY RUN'} | Scaffolding shaders/lang/${locale}.lang from ${sourceLocale}.lang (${src.formatVersion || 'unversioned'}) -> ${initVer}`);
    console.log(`  Keys: ${src.entries.size} | TODO markers: ${addTodo ? 'enabled' : 'disabled'}`);
    if (apply) {
        fs.writeFileSync(destPath, content, 'utf8');
        console.log(`\nCreated shaders/lang/${locale}.lang! Remember to add yourself to TRANSLATORS.md when submitting a PR.`);
    } else {
        console.log('\n[DRY RUN] No files written. Re-run with --apply to create the file.');
    }
    process.exit(0);
}

// ============================================================================
// MODE 2: --sync <locale> [--export-missing <outFile>]
// ============================================================================
if (flags.sync) {
    const locale = normalizeLocale(flags.sync);
    if (locale === sourceLocale) {
        console.error(`[GUARD] Cannot --sync the reference locale (${sourceLocale}) with itself.`);
        process.exit(1);
    }
    const targetPath = path.join(LANG_DIR, `${locale}.lang`);
    if (!fs.existsSync(targetPath)) {
        console.error(`[GUARD] shaders/lang/${locale}.lang does not exist (use --init ${locale} to create it).`);
        process.exit(1);
    }

    const target = parseLangFile(targetPath);
    const report = auditLocale(src, target, locale);
    const addTodo = !flags['no-todo'];
    const pruneObsolete = Boolean(flags['prune-obsolete']);

    // Optional --export-missing <outFile>
    if (flags['export-missing']) {
        const outPath = path.resolve(cfg.rootDir, String(flags['export-missing']));
        const missingSet = new Set(report.missing);
        const exportLines = [
            `## Missing keys for ${locale}.lang vs ${sourceLocale}.lang (${src.formatVersion || 'unversioned'})`,
            `## Translate the values below, then run: node tools/sync-lang.mjs --merge ${path.relative(cfg.rootDir, outPath).replace(/\\/g, '/')} --into ${locale} --apply`,
            '',
        ];
        for (const line of src.lines) {
            const km = line.match(/^([ \t]*)([A-Za-z0-9_.-]+)\s*=(.*)$/);
            if (km && missingSet.has(km[2])) {
                exportLines.push(`${km[2]} = ${km[3].replace(/^ /, '')}`);
            }
        }
        console.log(`Mode: ${apply ? 'APPLY' : 'DRY RUN'} | Exporting ${report.missing.length} missing key(s) for ${locale}.lang -> ${path.relative(cfg.rootDir, outPath).replace(/\\/g, '/')}`);
        if (apply) {
            fs.mkdirSync(path.dirname(outPath), { recursive: true });
            fs.writeFileSync(outPath, exportLines.join(src.eol), 'utf8');
        } else {
            console.log('\n[DRY RUN] No files written. Re-run with --apply to export.');
        }
        process.exit(0);
    }

    // Build synced file following en_US.lang structure while keeping all existing translations
    // Always upgrade schema version to source base: .i if incomplete, .b if complete with formatting/color issues
    const outLines = [];
    const nextVer = computeTargetFormatVersion(src.formatVersion, report.missing.length, report.colorIssues.length, Boolean(flags['bump-version']));
    let versionWritten = false;

    for (const line of src.lines) {
        if (!versionWritten && /^\s*##\s*Language\s+format\s+v\d+(?:\.\d+)*(?:\.[ib])?/i.test(line)) {
            outLines.push(`## Language format ${nextVer}`);
            versionWritten = true;
            continue;
        }
        const km = line.match(/^([ \t]*)([A-Za-z0-9_.-]+)\s*=(.*)$/);
        if (!km) {
            outLines.push(line);
            continue;
        }
        const [, indent, key] = km;
        const existing = target.entries.get(key);
        const sEntry = src.entries.get(key);
        const isUntranslatedStub = existing && existing.isTodo && sEntry && existing.value === sEntry.value;
        if (existing && !isUntranslatedStub) {
            outLines.push(`${indent}${key} = ${existing.value}`);
        } else {
            if (addTodo) outLines.push(`${indent}# TODO: translate`);
            outLines.push(line);
        }
    }

    if (!pruneObsolete && report.obsolete.length > 0) {
        outLines.push(
            '',
            '## [OBSOLETE KEYS — removed or renamed in en_US.lang; review and delete once migrated]',
        );
        for (const key of report.obsolete) {
            outLines.push(`# ${key} = ${target.entries.get(key).value}`);
        }
    }

    const content = outLines.join(src.eol).replace(/[\r\n]+$/, '') + (cfg.trailingNewline ? src.eol : '');

    console.log(`Mode: ${apply ? 'APPLY' : 'DRY RUN'} | Syncing shaders/lang/${locale}.lang against ${sourceLocale}.lang (${src.formatVersion || 'unversioned'})`);
    console.log(`  Preserved: ${report.present} key(s) | Inserted missing: ${report.missing.length} | Obsolete: ${report.obsolete.length} (${pruneObsolete ? 'pruned' : 'commented at EOF'})`);
    const verNote = nextVer.endsWith('.i')
        ? `(schema upgraded, incomplete: ${report.missing.length} untranslated${report.colorIssues.length > 0 ? `; also ${report.colorIssues.length} color/formatting issue(s) -> .b until fixed` : ''})`
        : (nextVer.endsWith('.b') ? `(complete, ${report.colorIssues.length} color/formatting issue(s))` : '(complete & clean)');
    console.log(`  Format header: ${target.formatVersion || '(none)'} -> ${nextVer} ${verNote}`);
    if (report.colorIssues.length > 0) {
        console.log(`  [WARN] ${report.colorIssues.length} existing color-tag issue(s) — run "node tools/sync-lang.mjs --check ${locale}" to inspect.`);
    }

    if (apply) {
        fs.writeFileSync(targetPath, content, 'utf8');
        console.log(`\nSynced shaders/lang/${locale}.lang! Run "node tools/sync-lang.mjs --check ${locale}" to verify.`);
    } else {
        console.log('\n[DRY RUN] No files modified. Re-run with --apply to write.');
    }
    process.exit(0);
}

// ============================================================================
// MODE 3: --merge <inFile> --into <locale>
// ============================================================================
if (flags.merge) {
    const inPath = path.resolve(cfg.rootDir, String(flags.merge));
    const locale = flags.into ? normalizeLocale(flags.into) : null;
    if (!locale) {
        console.error('Error: --merge requires --into <locale>. Example: --merge missing_zh_CN.lang --into zh_CN --apply');
        process.exit(1);
    }
    if (locale === sourceLocale) {
        console.error(`[GUARD] Refusing to --merge into the reference locale (${sourceLocale}).`);
        process.exit(1);
    }
    if (!fs.existsSync(inPath)) {
        console.error(`[GUARD] Merge input file not found: ${inPath}`);
        process.exit(1);
    }
    const targetPath = path.join(LANG_DIR, `${locale}.lang`);
    if (!fs.existsSync(targetPath)) {
        console.error(`[GUARD] Target shaders/lang/${locale}.lang does not exist (run --init ${locale} first).`);
        process.exit(1);
    }

    const incoming = parseLangFile(inPath);
    const target = parseLangFile(targetPath);
    const overwriteExisting = Boolean(flags['overwrite-existing']);

    let applied = 0;
    let skippedUnknown = 0;
    let skippedExisting = 0;
    const mergedMap = new Map(target.entries);

    for (const [key, entry] of incoming.entries) {
        if (!src.entries.has(key)) {
            skippedUnknown++;
            continue;
        }
        const already = mergedMap.has(key) && mergedMap.get(key).value !== src.entries.get(key).value;
        if (already && !overwriteExisting) {
            skippedExisting++;
            continue;
        }
        mergedMap.set(key, entry);
        applied++;
    }

    // Rewrite target in en_US.lang order, preserving existing translations + newly merged ones
    const remainingMissing = [];
    const outLines = [];
    for (const line of src.lines) {
        const km = line.match(/^([ \t]*)([A-Za-z0-9_.-]+)\s*=(.*)$/);
        if (!km) {
            outLines.push(line);
            continue;
        }
        const [, indent, key] = km;
        if (mergedMap.has(key)) {
            outLines.push(`${indent}${key} = ${mergedMap.get(key).value}`);
        } else {
            remainingMissing.push(key);
            if (!flags['no-todo']) outLines.push(`${indent}# TODO: translate`);
            outLines.push(line);
        }
    }

    const mergeColorErrs = countMapColorIssues(src.entries, mergedMap);
    const mergeVer = computeTargetFormatVersion(src.formatVersion, remainingMissing.length, mergeColorErrs, Boolean(flags['bump-version']));
    for (let i = 0; i < outLines.length; i++) {
        if (/^\s*##\s*Language\s+format\s+v\d+(?:\.\d+)*(?:\.[ib])?/i.test(outLines[i])) {
            outLines[i] = `## Language format ${mergeVer}`;
            break;
        }
    }

    console.log(`Mode: ${apply ? 'APPLY' : 'DRY RUN'} | Merging ${path.relative(cfg.rootDir, inPath).replace(/\\/g, '/')} -> shaders/lang/${locale}.lang`);
    console.log(`  Merged: ${applied} key(s) | Skipped existing: ${skippedExisting} | Unknown keys ignored: ${skippedUnknown} | Remaining missing: ${remainingMissing.length} | Format: ${mergeVer}`);

    if (apply && applied > 0) {
        const content = outLines.join(src.eol).replace(/[\r\n]+$/, '') + (cfg.trailingNewline ? src.eol : '');
        fs.writeFileSync(targetPath, content, 'utf8');
        console.log(`\nMerged into shaders/lang/${locale}.lang! Run "node tools/sync-lang.mjs --check ${locale}" to verify.`);
    } else if (!apply) {
        console.log('\n[DRY RUN] No files modified. Re-run with --apply to merge.');
    }
    process.exit(0);
}

// ============================================================================
// MODE 4: --clone-dim <locale> --from DIM0 --to DIMn5 ...
// ============================================================================
if (flags['clone-dim']) {
    const locale = normalizeLocale(flags['clone-dim']);
    const fromDim = flags.from ? String(flags.from) : null;
    const toDim = flags.to ? String(flags.to) : null;
    const fromName = flags['from-name'] ? String(flags['from-name']) : null;
    const toName = flags['to-name'] ? String(flags['to-name']) : null;
    const fromIn = flags['from-in'] ? String(flags['from-in']) : fromName;
    const toIn = flags['to-in'] ? String(flags['to-in']) : toName;

    if (!fromDim || !toDim || !fromName || !toName || !/^DIM[A-Za-z0-9]+$/.test(fromDim) || !/^DIM[A-Za-z0-9]+$/.test(toDim)) {
        console.error('Error: Usage: node tools/sync-lang.mjs --clone-dim <locale> --from DIM0 --to DIMn5 --from-name "<Overworld>" --to-name "<Undergarden>" [--from-in "<in Overworld>"] [--to-in "<in Undergarden>"] [--apply]');
        process.exit(1);
    }
    if (locale === sourceLocale) {
        console.error(`[GUARD] Refusing to --clone-dim on the reference locale (${sourceLocale}).`);
        process.exit(1);
    }
    const targetPath = path.join(LANG_DIR, `${locale}.lang`);
    if (!fs.existsSync(targetPath)) {
        console.error(`[GUARD] shaders/lang/${locale}.lang does not exist.`);
        process.exit(1);
    }

    const fromTag = fromDim.slice(3);
    const toTag = toDim.slice(3);
    const fromPrefix = `WORLD${fromTag}`;
    const toPrefix = `WORLD${toTag}`;
    const target = parseLangFile(targetPath);
    const overwriteExisting = Boolean(flags['overwrite-existing']);

    function escapeRx(s) {
        return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }

    // Collect all translated keys belonging to fromDim / fromPrefix
    const cloned = new Map();
    for (const [key, entry] of target.entries) {
        let destKey = null;
        if (key === `screen.${fromDim}` || key === `screen.${fromDim}.comment` || key.startsWith(`screen.${fromDim}_`)) {
            destKey = key.replace(`screen.${fromDim}`, `screen.${toDim}`);
        } else if (key.startsWith(`option.${fromPrefix}_`) || key.startsWith(`value.${fromPrefix}_`)) {
            destKey = key.replace(`${fromPrefix}_`, `${toPrefix}_`);
        }
        if (!destKey || !src.entries.has(destKey)) continue;
        if (!overwriteExisting && target.entries.has(destKey) && target.entries.get(destKey).value !== src.entries.get(destKey).value) {
            continue;
        }
        let val = entry.value;
        if (fromIn && toIn && fromIn !== fromName) {
            val = val.replace(new RegExp(escapeRx(fromIn), 'g'), toIn);
        }
        val = val.replace(new RegExp(escapeRx(fromName), 'g'), toName);
        cloned.set(destKey, val);
    }

    console.log(`Mode: ${apply ? 'APPLY' : 'DRY RUN'} | Cloning translated ${fromDim} (${fromPrefix}_*) -> ${toDim} (${toPrefix}_*) in shaders/lang/${locale}.lang`);
    console.log(`  Keys to populate: ${cloned.size}`);

    if (cloned.size === 0) {
        console.log('  Nothing to clone (either source dimension is not translated yet or target keys are already translated; pass --overwrite-existing to replace).');
        process.exit(0);
    }

    if (apply) {
        const merged = new Map(target.entries);
        for (const [k, v] of cloned) merged.set(k, { value: v });
        const outLines = [];
        for (const line of src.lines) {
            const km = line.match(/^([ \t]*)([A-Za-z0-9_.-]+)\s*=(.*)$/);
            if (!km) {
                outLines.push(line);
                continue;
            }
            const [, indent, key] = km;
            if (merged.has(key)) outLines.push(`${indent}${key} = ${merged.get(key).value}`);
            else outLines.push(line);
        }
        const cloneMissing = [...src.entries.keys()].filter((k) => !merged.has(k)).length;
        const cloneColorErrs = countMapColorIssues(src.entries, merged);
        const cloneVer = computeTargetFormatVersion(src.formatVersion, cloneMissing, cloneColorErrs, Boolean(flags['bump-version']));
        for (let i = 0; i < outLines.length; i++) {
            if (/^\s*##\s*Language\s+format\s+v\d+(?:\.\d+)*(?:\.[ib])?/i.test(outLines[i])) {
                outLines[i] = `## Language format ${cloneVer}`;
                break;
            }
        }
        const content = outLines.join(src.eol).replace(/[\r\n]+$/, '') + (cfg.trailingNewline ? src.eol : '');
        fs.writeFileSync(targetPath, content, 'utf8');
        console.log(`\nPopulated ${cloned.size} key(s) in shaders/lang/${locale}.lang! Review wording for natural grammar, then run --check ${locale}.`);
    } else {
        console.log('\n[DRY RUN] No files modified. Re-run with --apply to clone dimension translations.');
    }
    process.exit(0);
}

// ============================================================================
// MODE 4C: --sync-dims <locale|all> [--from DIM0] [--only-missing] [--apply]
// Copies all translated per-dimension options, values, prefixes, suffixes, and
// sub-screens from one canonical dimension (default DIM0 / Overworld) across
// every other dimension, preserving each dimension's own top-level screen.DIM<tag>
// and screen.DIM<tag>.comment identity keys.
// ============================================================================
if (flags['sync-dims']) {
    const targetArg = normalizeLocale(flags['sync-dims']);
    const onlyMissing = Boolean(flags['only-missing']);
    const fromDimRaw = String(flags.from || 'DIM0').trim();
    const fromTag = fromDimRaw.replace(/^(?:DIM|WORLD)/i, '');

    const dimTags = [];
    for (const k of src.entries.keys()) {
        const m = k.match(/^screen\.DIM(n?\d+)$/);
        if (m) dimTags.push(m[1]);
    }
    if (!dimTags.includes(fromTag)) {
        console.error(`[GUARD] Source dimension "${fromDimRaw}" (tag "${fromTag}") not found in ${sourceLocale}.lang. Available: ${dimTags.map((t) => 'DIM' + t).join(', ')}`);
        process.exit(1);
    }

    const localesToSync = targetArg.toLowerCase() === 'all'
        ? fs.readdirSync(LANG_DIR)
            .filter((f) => f.endsWith('.lang') && normalizeLocale(f) !== sourceLocale)
            .map(normalizeLocale)
            .sort()
        : [targetArg];

    if (localesToSync.includes(sourceLocale)) {
        console.error(`[GUARD] Refusing to --sync-dims on the reference locale (${sourceLocale}).`);
        process.exit(1);
    }

    function escapeRx(s) {
        return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }
    function extractDimName(tag, map) {
        const key = `screen.DIM${tag}`;
        const raw = map.get(key) || src.entries.get(key)?.value || '';
        return raw.replace(/\s*(?:settings|设置|настройки)\s*$/i, '').replace(/^\s*(?:Настройки)\s+/i, '').trim();
    }

    const fromPref = `WORLD${fromTag}_`;
    let grandTotal = 0;

    for (const loc of localesToSync) {
        const targetPath = path.join(LANG_DIR, `${loc}.lang`);
        if (!fs.existsSync(targetPath)) {
            console.error(`[GUARD] shaders/lang/${loc}.lang does not exist.`);
            process.exit(1);
        }
        const target = parseLangFile(targetPath);
        const merged = new Map();
        for (const [k, v] of target.entries) merged.set(k, v.value);

        const srcDimName = extractDimName(fromTag, merged);
        let patchedCount = 0;
        const perDim = new Map();

        for (const destTag of dimTags) {
            if (destTag === fromTag) continue;
            const destPref = `WORLD${destTag}_`;
            const destDimName = extractDimName(destTag, merged);
            let dimPatched = 0;

            for (const [k, tEntry] of target.entries) {
                let destKey = null;
                if (k.startsWith(`screen.DIM${fromTag}_`)) {
                    destKey = k.replace(`screen.DIM${fromTag}_`, `screen.DIM${destTag}_`);
                } else if (/^(?:option|value|prefix|suffix)\./.test(k) && k.includes(`.${fromPref}`)) {
                    destKey = k.replace(`.${fromPref}`, `.${destPref}`);
                }
                if (!destKey || !src.entries.has(destKey)) continue;
                if (onlyMissing && merged.has(destKey) && merged.get(destKey) !== src.entries.get(destKey).value) {
                    continue;
                }
                let nextVal = tEntry.value;
                if (srcDimName && destDimName && srcDimName !== destDimName && nextVal.includes(srcDimName)) {
                    nextVal = nextVal.replace(new RegExp(escapeRx(srcDimName), 'g'), destDimName);
                }
                if (merged.get(destKey) === nextVal) continue;
                merged.set(destKey, nextVal);
                patchedCount++;
                dimPatched++;
            }
            if (dimPatched > 0) perDim.set(`DIM${destTag}`, dimPatched);
        }

        grandTotal += patchedCount;
        const remainingMissing = [...src.entries.keys()].filter((k) => !merged.has(k)).length;
        const syncDimColorErrs = countMapColorIssues(src.entries, merged);
        const syncDimVer = computeTargetFormatVersion(src.formatVersion, remainingMissing, syncDimColorErrs, Boolean(flags['bump-version']));
        console.log(`Mode: ${apply ? 'APPLY' : 'DRY RUN'} | Syncing DIM${fromTag} (${fromPref}*) -> all other dimensions in shaders/lang/${loc}.lang`);
        console.log(`  Patched: ${patchedCount} key(s) | Remaining missing: ${remainingMissing} | Format: ${target.formatVersion || '(none)'} -> ${syncDimVer}`);
        if (perDim.size > 0) {
            console.log('  By dimension: ' + [...perDim.entries()].map(([d, n]) => `${d}(${n})`).join(', '));
        }

        if (apply && patchedCount > 0) {
            const outLines = [];
            let verWritten = false;
            for (const line of src.lines) {
                if (!verWritten && /^\s*##\s*Language\s+format\s+v\d+(?:\.\d+)*(?:\.[ib])?/i.test(line)) {
                    outLines.push(`## Language format ${syncDimVer}`);
                    verWritten = true;
                    continue;
                }
                const km = line.match(/^([ \t]*)([A-Za-z0-9_.-]+)\s*=(.*)$/);
                if (!km) {
                    outLines.push(line);
                    continue;
                }
                const [, indent, key] = km;
                if (merged.has(key)) outLines.push(`${indent}${key} = ${merged.get(key)}`);
            }
            const obsolete = [...target.entries.keys()].filter((k) => !src.entries.has(k));
            if (obsolete.length > 0 && !flags['prune-obsolete']) {
                outLines.push('', '## [OBSOLETE KEYS — removed or renamed in en_US.lang; review and delete once migrated]');
                for (const k of obsolete) outLines.push(`# ${k} = ${target.entries.get(k).value}`);
            }
            const content = outLines.join(src.eol).replace(/[\r\n]+$/, '') + (cfg.trailingNewline ? src.eol : '');
            fs.writeFileSync(targetPath, content, 'utf8');
        }
    }

    if (grandTotal === 0) {
        console.log('\n  No dimension option/value keys needed patching (translate DIM' + fromTag + ' keys first, or all other dimensions already match).');
    } else if (!apply) {
        console.log('\n[DRY RUN] No files modified. Re-run with --apply to write patched dimension translations.');
    } else {
        console.log(`\nPatched ${grandTotal} dimension key(s) across ${localesToSync.length} locale(s)!`);
    }
    process.exit(0);
}

// ============================================================================
// MODE 4B: --auto-upgrade <locale> (Auto-propagate dimension & shared translations)
// ============================================================================
if (flags['auto-upgrade']) {
    const locale = normalizeLocale(flags['auto-upgrade']);
    if (locale === sourceLocale) {
        console.error(`[GUARD] Refusing to --auto-upgrade the reference locale (${sourceLocale}).`);
        process.exit(1);
    }
    const targetPath = path.join(LANG_DIR, `${locale}.lang`);
    if (!fs.existsSync(targetPath)) {
        console.error(`[GUARD] shaders/lang/${locale}.lang does not exist (run --init ${locale} first).`);
        process.exit(1);
    }

    const target = parseLangFile(targetPath);
    const overwriteExisting = Boolean(flags['overwrite-existing']);
    const merged = new Map();
    for (const [k, v] of target.entries) merged.set(k, v.value);

    // 1. Learn reusable exact-English -> translated phrases (case-insensitive, e.g. OFF/Off, On, etc.)
    //    Uses majority vote when a short label has multiple translations across the file.
    const enCounts = new Map(); // lower(enVal) -> Map<trVal, count>
    for (const [k, sEntry] of src.entries) {
        const tEntry = target.entries.get(k);
        if (!tEntry) continue;
        const enVal = sEntry.value;
        const trVal = tEntry.value;
        if (!enVal || !trVal || enVal === trVal || enVal.length > 48 || enVal.includes('§')) continue;
        const norm = enVal.toLowerCase();
        if (!enCounts.has(norm)) enCounts.set(norm, new Map());
        const cm = enCounts.get(norm);
        cm.set(trVal, (cm.get(trVal) || 0) + 1);
    }
    const enToTranslated = new Map();
    for (const [enVal, cm] of enCounts) {
        let bestTr = null;
        let bestN = 0;
        for (const [trVal, n] of cm) {
            if (n > bestN) { bestN = n; bestTr = trVal; }
        }
        if (bestTr) enToTranslated.set(enVal, bestTr);
    }

    // 2. Discover all actual numeric/negative DIM<tag> dimension groups (DIM0, DIMn1, DIM1, DIMn5, DIM999...)
    const dimTags = [];
    for (const k of src.entries.keys()) {
        const m = k.match(/^screen\.DIM(n?\d+)$/);
        if (m) dimTags.push(m[1]);
    }

    // Pick best-translated dimension as template (or explicit --from DIM0)
    let templateTag = flags.from ? String(flags.from).replace(/^DIM/, '') : null;
    if (!templateTag) {
        let bestCount = -1;
        for (const tag of dimTags) {
            const pref = `WORLD${tag}_`;
            let cnt = 0;
            for (const k of target.entries.keys()) {
                if ((k.startsWith(`option.${pref}`) || k.startsWith(`value.${pref}`) || k.startsWith(`screen.DIM${tag}`)) && src.entries.has(k)) {
                    cnt++;
                }
            }
            if (cnt > bestCount) {
                bestCount = cnt;
                templateTag = tag;
            }
        }
    }

    function escapeRx(s) {
        return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }

    // Extract localized dimension display name from screen.DIM<tag> ("<Name> settings" -> "<Name>")
    function getDimDisplayName(tag, map, fallbackSrc) {
        const key = `screen.DIM${tag}`;
        const raw = map.get(key) || fallbackSrc.entries.get(key)?.value || `DIM${tag}`;
        return raw.replace(/\s*settings\s*$/i, '').trim();
    }

    let upgradedByExact = 0;
    let upgradedByDimClone = 0;
    const perDimCounts = new Map();

    // Step A: Fill missing keys across ALL dimensions by cloning from best-translated template dimension
    if (templateTag && dimTags.includes(templateTag)) {
        const tplPref = `WORLD${templateTag}_`;
        const tplName = getDimDisplayName(templateTag, merged, src);

        for (const destTag of dimTags) {
            if (destTag === templateTag) continue;
            const destPref = `WORLD${destTag}_`;
            const destName = getDimDisplayName(destTag, merged, src);
            let dimAdded = 0;

            for (const [k, trVal] of target.entries) {
                let destKey = null;
                if (k === `screen.DIM${templateTag}.comment` || k.startsWith(`screen.DIM${templateTag}_`)) {
                    destKey = k.replace(`screen.DIM${templateTag}`, `screen.DIM${destTag}`);
                } else if (k.startsWith(`option.${tplPref}`) || k.startsWith(`value.${tplPref}`)) {
                    destKey = k.replace(tplPref, destPref);
                }
                if (!destKey || !src.entries.has(destKey)) continue;
                const already = merged.has(destKey) && merged.get(destKey) !== src.entries.get(destKey).value;
                if (already && !overwriteExisting) continue;

                // Swap dimension name if present; keep color tags aligned with destKey's en_US reference
                let val = trVal.value;
                if (tplName && destName && tplName !== destName && val.includes(tplName)) {
                    val = val.replace(new RegExp(escapeRx(tplName), 'g'), destName);
                }
                merged.set(destKey, val);
                upgradedByDimClone++;
                dimAdded++;
            }
            if (dimAdded > 0) perDimCounts.set(`DIM${destTag}`, dimAdded);
        }
    }

    // Step B: Fill remaining missing exact-match short phrases (case-insensitive: OFF/Off, On, Features, etc.)
    for (const [k, sEntry] of src.entries) {
        if (merged.has(k) && merged.get(k) !== sEntry.value) continue;
        const known = enToTranslated.get(sEntry.value.toLowerCase());
        if (known) {
            merged.set(k, known);
            upgradedByExact++;
        }
    }

    const totalUpgraded = upgradedByDimClone + upgradedByExact;
    const remainingMissing = [...src.entries.keys()].filter((k) => !merged.has(k)).length;
    const upgColorErrs = countMapColorIssues(src.entries, merged);
    const upgVer = computeTargetFormatVersion(src.formatVersion, remainingMissing, upgColorErrs, Boolean(flags['bump-version']));
    const obsoleteCount = [...target.entries.keys()].filter((k) => !src.entries.has(k)).length;
    const schemaChanged = target.formatVersion !== upgVer || obsoleteCount > 0;

    console.log(`Mode: ${apply ? 'APPLY' : 'DRY RUN'} | Auto-Upgrading shaders/lang/${locale}.lang`);
    console.log(`  Template dimension      : ${templateTag ? 'DIM' + templateTag : '(none translated yet)'}`);
    console.log(`  Upgraded via dim clone  : ${upgradedByDimClone} key(s)`);
    console.log(`  Upgraded via exact match: ${upgradedByExact} key(s) (shared labels/values like Off, On, etc.)`);
    console.log(`  Total upgraded          : ${totalUpgraded} key(s) | Remaining missing: ${remainingMissing} | Obsolete cleaned: ${obsoleteCount}`);
    console.log(`  Format version          : ${target.formatVersion || '(none)'} -> ${upgVer}`);
    if (perDimCounts.size > 0) {
        console.log('  Per-dimension upgrades  : ' + [...perDimCounts.entries()].map(([d, n]) => `${d}(+${n})`).join(', '));
    }
    if (totalUpgraded === 0 && !schemaChanged) {
        console.log('\n  Tip: Translate Overworld (DIM0) first, then run --auto-upgrade or --sync-dims to propagate all options across every other dimension!');
    }

    if (apply && (totalUpgraded > 0 || schemaChanged)) {
        const outLines = [];
        let verWritten = false;
        for (const line of src.lines) {
            if (!verWritten && /^\s*##\s*Language\s+format\s+v\d+(?:\.\d+)*(?:\.[ib])?/i.test(line)) {
                outLines.push(`## Language format ${upgVer}`);
                verWritten = true;
                continue;
            }
            const km = line.match(/^([ \t]*)([A-Za-z0-9_.-]+)\s*=(.*)$/);
            if (!km) {
                outLines.push(line);
                continue;
            }
            const [, indent, key] = km;
            if (merged.has(key)) outLines.push(`${indent}${key} = ${merged.get(key)}`);
        }
        // Keep obsolete keys commented at EOF so nothing is lost
        const obsolete = [...target.entries.keys()].filter((k) => !src.entries.has(k));
        if (obsolete.length > 0 && !flags['prune-obsolete']) {
            outLines.push('', '## [OBSOLETE KEYS — removed or renamed in en_US.lang; review and delete once migrated]');
            for (const k of obsolete) outLines.push(`# ${k} = ${target.entries.get(k).value}`);
        }
        const content = outLines.join(src.eol).replace(/[\r\n]+$/, '') + (cfg.trailingNewline ? src.eol : '');
        fs.writeFileSync(targetPath, content, 'utf8');
        console.log(`\nAuto-upgraded shaders/lang/${locale}.lang! Review dimension wording and run "node tools/sync-lang.mjs --check ${locale}".`);
    } else if (!apply) {
        console.log('\n[DRY RUN] No files modified. Re-run with --apply to write auto-upgraded keys.');
    }
    process.exit(0);
}

// ============================================================================
// MODE 5: --check <locale|all>
// ============================================================================
if (flags.check) {
    const req = String(flags.check);
    const locales = req.toLowerCase() === 'all' ? listTargetLocales() : [normalizeLocale(req)];
    const limit = Number(flags.limit || 25);
    let hasProblems = false;

    for (const loc of locales) {
        const p = path.join(LANG_DIR, `${loc}.lang`);
        if (!fs.existsSync(p)) {
            console.error(`Error: shaders/lang/${loc}.lang not found.`);
            process.exit(1);
        }
        const parsed = parseLangFile(p);
        const r = auditLocale(src, parsed, loc);
        if (r.colorIssues.length > 0 || r.duplicateKeys.length > 0 || r.missing.length > 0 || !r.versionMatches) {
            hasProblems = true;
        }

        const verLabel = r.versionMatches
            ? `(matches ${sourceLocale})`
            : (r.schemaMatches && r.versionSub === 'i'
                ? `(schema upgraded to ${src.formatVersion}, incomplete)`
                : (r.schemaMatches && r.versionSub === 'b'
                    ? `(complete on ${src.formatVersion}, has formatting/color issues)`
                    : `(OUTDATED — ${sourceLocale} is ${src.formatVersion})`));
        console.log(`\n=== ${loc}.lang (${r.present}/${r.total} keys = ${r.pct}%) ===`);
        console.log(`  Format version : ${r.formatVersion} ${verLabel}`);
        console.log(`  Missing keys   : ${r.missing.length}`);
        console.log(`  Obsolete keys  : ${r.obsolete.length}`);
        console.log(`  Same as English: ${r.identical.length}`);
        console.log(`  Color issues   : ${r.colorIssues.length}`);
        console.log(`  Duplicate keys : ${r.duplicateKeys.length}`);
        console.log(`  # TODO markers : ${r.todoCount}`);
        if (r.hasBom) console.log('  [WARN] File starts with UTF-8 BOM (save as UTF-8 without BOM)');
        if (r.trailingNewline) console.log('  [WARN] File has a trailing newline at EOF');

        if (r.colorIssues.length > 0) {
            console.log('\n  Color-tag issues:');
            for (const c of r.colorIssues.slice(0, limit)) {
                console.log(`    - ${loc}.lang:${c.line} ${c.key}: ${c.reason}`);
            }
            if (r.colorIssues.length > limit) console.log(`    ... and ${r.colorIssues.length - limit} more`);
        }
        if (r.duplicateKeys.length > 0) {
            console.log('\n  Duplicate keys:');
            for (const d of r.duplicateKeys.slice(0, limit)) console.log(`    - ${loc}.lang:${d.line} ${d.key}`);
        }
        if (flags['list-missing'] && r.missing.length > 0) {
            console.log(`\n  Missing keys (showing up to ${limit}):`);
            for (const k of r.missing.slice(0, limit)) console.log(`    - ${k}`);
            if (r.missing.length > limit) console.log(`    ... and ${r.missing.length - limit} more`);
        }
        if (flags['list-obsolete'] && r.obsolete.length > 0) {
            console.log(`\n  Obsolete keys (showing up to ${limit}):`);
            for (const k of r.obsolete.slice(0, limit)) console.log(`    - ${k}`);
            if (r.obsolete.length > limit) console.log(`    ... and ${r.obsolete.length - limit} more`);
        }
    }
    process.exit(hasProblems ? 1 : 0);
}

// ============================================================================
// MODE 6 (Default): --status
// ============================================================================
const locales = listTargetLocales();
const staleSource = auditSourceStaleKeys();
console.log(`Reference: ${sourceLocale}.lang | Format: ${src.formatVersion || '(none)'} | Total keys: ${src.entries.size} | Stale in ${sourceLocale}: ${staleSource.length}\n`);
console.log('Locale   Format     Coverage           Missing  Obsolete  ColorErr  TODOs');
console.log('-------  ---------  -----------------  -------  --------  --------  -----');
for (const loc of locales) {
    const parsed = parseLangFile(path.join(LANG_DIR, `${loc}.lang`));
    const r = auditLocale(src, parsed, loc);
    const cov = `${String(r.present).padStart(4)}/${String(r.total).padEnd(4)} (${r.pct.padStart(5)}%)`;
    console.log(
        `${loc.padEnd(7)}  ${r.formatVersion.padEnd(9)}  ${cov.padEnd(17)}  ${String(r.missing.length).padStart(7)}  ${String(r.obsolete.length).padStart(8)}  ${String(r.colorIssues.length).padStart(8)}  ${String(r.todoCount).padStart(5)}`
    );
}
console.log('\nTips:');
console.log('  Inspect details : node tools/sync-lang.mjs --check <locale> --list-missing --list-obsolete');
console.log('  Update a locale : node tools/sync-lang.mjs --sync <locale> [--apply]');
console.log('  New language    : node tools/sync-lang.mjs --init <ll_CC> [--apply]');