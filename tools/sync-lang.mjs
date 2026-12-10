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
  node tools/sync-lang.mjs --check <locale|all> [--list-missing] [--list-obsolete] [--limit 30]
  node tools/sync-lang.mjs --init <locale> [--no-todo] [--overwrite] [--apply]
  node tools/sync-lang.mjs --sync <locale> [--no-todo] [--prune-obsolete] [--bump-version] [--apply]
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
  --bump-version        Update "## Language format vX.Y.Z" even if keys are still missing
  --overwrite           Allow --init to overwrite an existing locale file
  --overwrite-existing  Allow --merge or --clone-dim to replace already-translated keys`);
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
    const entries = new Map(); // key -> { value, line, indent, rawLine }
    const duplicateKeys = [];
    let todoCount = 0;

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const vm = line.match(/^\s*##\s*Language\s+format\s+(v[\d.]+)/i);
        if (vm && !formatVersion) formatVersion = vm[1];
        if (/^\s*#\s*TODO\b/i.test(line)) todoCount++;

        const km = line.match(/^([ \t]*)([A-Za-z0-9_.-]+)\s*=(.*)$/);
        if (!km) continue;
        const [, indent, key, rawVal] = km;
        const value = rawVal.replace(/^ /, '');
        if (entries.has(key)) duplicateKeys.push({ key, line: i + 1 });
        entries.set(key, { value, line: i + 1, indent, rawLine: line });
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
        duplicateKeys,
        todoCount,
    };
}

function extractColorCodes(val) {
    const opens = (val.match(/§[0-9a-f]/gi) || []).map((c) => c.toLowerCase());
    const resets = (val.match(/§r/gi) || []).length;
    return { opens, resets };
}

function auditLocale(src, target, localeName) {
    const missing = [];
    const obsolete = [];
    const identical = [];
    const colorIssues = [];

    for (const [key, sEntry] of src.entries) {
        const tEntry = target.entries.get(key);
        if (!tEntry) {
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

    return {
        locale: localeName,
        formatVersion: target.formatVersion || '(none)',
        versionMatches: !src.formatVersion || target.formatVersion === src.formatVersion,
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
    const outLines = [];
    for (const line of src.lines) {
        const km = line.match(/^([ \t]*)([A-Za-z0-9_.-]+)\s*=(.*)$/);
        if (km && addTodo) {
            outLines.push(`${km[1]}# TODO: translate`);
        }
        outLines.push(line);
    }
    const content = outLines.join(src.eol).replace(/[\r\n]+$/, '') + (cfg.trailingNewline ? src.eol : '');

    console.log(`Mode: ${apply ? 'APPLY' : 'DRY RUN'} | Scaffolding shaders/lang/${locale}.lang from ${sourceLocale}.lang (${src.formatVersion || 'unversioned'})`);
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
    const outLines = [];
    const shouldBump = Boolean(flags['bump-version']) || report.missing.length === 0;
    let versionWritten = false;

    for (const line of src.lines) {
        if (!versionWritten && /^\s*##\s*Language\s+format\s+v[\d.]+/i.test(line)) {
            const ver = shouldBump ? (src.formatVersion || 'v1.0.0') : (target.formatVersion || src.formatVersion || 'v1.0.0');
            outLines.push(`## Language format ${ver}`);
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
        if (existing) {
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
    console.log(`  Format header: ${target.formatVersion || '(none)'} -> ${shouldBump ? src.formatVersion : (target.formatVersion || src.formatVersion)} ${!shouldBump && report.missing.length > 0 ? '(kept until 100% translated; pass --bump-version to force)' : ''}`);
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

    // Keep version aligned if fully translated or --bump-version
    if (remainingMissing.length > 0 && !flags['bump-version'] && target.formatVersion) {
        for (let i = 0; i < outLines.length; i++) {
            if (/^\s*##\s*Language\s+format\s+v[\d.]+/i.test(outLines[i])) {
                outLines[i] = `## Language format ${target.formatVersion}`;
                break;
            }
        }
    }

    console.log(`Mode: ${apply ? 'APPLY' : 'DRY RUN'} | Merging ${path.relative(cfg.rootDir, inPath).replace(/\\/g, '/')} -> shaders/lang/${locale}.lang`);
    console.log(`  Merged: ${applied} key(s) | Skipped existing: ${skippedExisting} | Unknown keys ignored: ${skippedUnknown} | Remaining missing: ${remainingMissing.length}`);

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
        // Preserve target's format version unless --bump-version
        if (!flags['bump-version'] && target.formatVersion) {
            for (let i = 0; i < outLines.length; i++) {
                if (/^\s*##\s*Language\s+format\s+v[\d.]+/i.test(outLines[i])) {
                    outLines[i] = `## Language format ${target.formatVersion}`;
                    break;
                }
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

        console.log(`\n=== ${loc}.lang (${r.present}/${r.total} keys = ${r.pct}%) ===`);
        console.log(`  Format version : ${r.formatVersion} ${r.versionMatches ? '(matches ' + sourceLocale + ')' : '(OUTDATED — ' + sourceLocale + ' is ' + src.formatVersion + ')'}`);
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
console.log(`Reference: ${sourceLocale}.lang | Format: ${src.formatVersion || '(none)'} | Total keys: ${src.entries.size}\n`);
console.log('Locale   Format   Coverage           Missing  Obsolete  ColorErr  TODOs');
console.log('-------  -------  -----------------  -------  --------  --------  -----');
for (const loc of locales) {
    const parsed = parseLangFile(path.join(LANG_DIR, `${loc}.lang`));
    const r = auditLocale(src, parsed, loc);
    const cov = `${String(r.present).padStart(4)}/${String(r.total).padEnd(4)} (${r.pct.padStart(5)}%)`;
    console.log(
        `${loc.padEnd(7)}  ${r.formatVersion.padEnd(7)}  ${cov.padEnd(17)}  ${String(r.missing.length).padStart(7)}  ${String(r.obsolete.length).padStart(8)}  ${String(r.colorIssues.length).padStart(8)}  ${String(r.todoCount).padStart(5)}`
    );
}
console.log('\nTips:');
console.log('  Inspect details : node tools/sync-lang.mjs --check <locale> --list-missing --list-obsolete');
console.log('  Update a locale : node tools/sync-lang.mjs --sync <locale> [--apply]');
console.log('  New language    : node tools/sync-lang.mjs --init <ll_CC> [--apply]');