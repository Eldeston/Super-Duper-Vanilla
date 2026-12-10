#!/usr/bin/env node
/**
 * Super Duper Vanilla — Offline Shaderpack & Docs Validator
 * Reusable as both a CLI tool and an imported module (used by tools/dev-server.mjs).
 *
 * Usage:
 *   node tools/validate-pack.mjs
 *   node tools/validate-pack.mjs --no-docs
 *   node tools/validate-pack.mjs --docs-only
 *   node tools/validate-pack.mjs --json
 */

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { isWorldWrapperFile, loadPackConfig } from './lib/pack-config.mjs';

function walkFiles(dir, filterFn = () => true) {
    const out = [];
    if (!fs.existsSync(dir)) return out;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) out.push(...walkFiles(full, filterFn));
        else if (filterFn(full, entry.name)) out.push(full);
    }
    return out;
}

/**
 * Runs the full validation suite and returns a structured report object.
 */
export function runValidation(options = {}) {
    const startMs = Date.now();
    const ROOT = path.resolve(options.rootDir || process.cwd());
    const skipDocs = Boolean(options.skipDocs);
    const docsOnly = Boolean(options.docsOnly);
    const silent = Boolean(options.silent);
    const disabledSet = new Set(options.disabledChecks || []);
    if (skipDocs) disabledSet.add('docs');
    const isEnabled = (id) => !disabledSet.has(id);
    function addSkippedSection(id, title) {
        sections.push({ id, title, summary: 'Skipped (paused in scan controls)', status: 'skipped', errors: [], warnings: [] });
    }

    let cfg;
    try {
        cfg = loadPackConfig(ROOT);
    } catch {
        cfg = {
            rootDir: ROOT,
            shadersDir: path.join(ROOT, 'shaders'),
            extraWrapperExts: [],
            referenceWorld: 'world0',
        };
    }

    const SHADERS = cfg.shadersDir;
    const extraExts = cfg.extraWrapperExts || [];
    const warmCache = options.warmCache instanceof Map ? options.warmCache : null;
    const trustWarmCache = Boolean(options.trustWarmCache && warmCache);
    const scanFileCache = new Map();
    const existsCache = new Map();

    function readCached(filePath) {
        if (scanFileCache.has(filePath)) return scanFileCache.get(filePath);
        if (warmCache) {
            const hit = warmCache.get(filePath);
            if (trustWarmCache && hit) {
                scanFileCache.set(filePath, hit.content);
                return hit.content;
            }
            try {
                const st = fs.statSync(filePath);
                if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) {
                    scanFileCache.set(filePath, hit.content);
                    return hit.content;
                }
                const content = fs.readFileSync(filePath, 'utf8');
                warmCache.set(filePath, { mtimeMs: st.mtimeMs, size: st.size, content });
                scanFileCache.set(filePath, content);
                return content;
            } catch {
                // fall through to direct read
            }
        }
        const content = fs.readFileSync(filePath, 'utf8');
        scanFileCache.set(filePath, content);
        return content;
    }

    function existsCached(filePath) {
        if (existsCache.has(filePath)) return existsCache.get(filePath);
        const ok = fs.existsSync(filePath);
        existsCache.set(filePath, ok);
        return ok;
    }

    const sections = [];
    let currentSection = null;
    let totalErrors = 0;
    let totalWarnings = 0;

    function rel(p) {
        return path.relative(ROOT, p).replace(/\\/g, '/');
    }

    function beginSection(id, title) {
        currentSection = { id, title, summary: '', status: 'pass', errors: [], warnings: [] };
        sections.push(currentSection);
        if (!silent) console.log(`\n=== ${title} ===`);
    }

    function endSection(summary) {
        currentSection.summary = summary;
        currentSection.status = currentSection.errors.length > 0
            ? 'fail'
            : (currentSection.warnings.length > 0 ? 'warn' : 'pass');
        if (!silent) console.log(`  ${summary}`);
    }

    function err(message, file = null, line = null) {
        totalErrors++;
        currentSection.errors.push({ message, file, line });
        if (!silent) console.error(`  [ERROR] ${message}`);
    }

    function warn(message, file = null, line = null) {
        totalWarnings++;
        currentSection.warnings.push({ message, file, line });
        if (!silent) console.warn(`  [WARN]  ${message}`);
    }

    function getWorldDirs() {
        if (!fs.existsSync(SHADERS)) return [];
        return fs.readdirSync(SHADERS, { withFileTypes: true })
            .filter((d) => d.isDirectory() && /^world-?\d+$/.test(d.name))
            .map((d) => d.name)
            .sort();
    }

    if (!docsOnly) {
        // Single directory walk collects all files in shaders/ and populates existsCache (0 syscalls for #include hits!)
        const allShaderDirFiles = walkFiles(SHADERS);
        const shaderFiles = [];
        const jsonFiles = [];
        for (const f of allShaderDirFiles) {
            existsCache.set(f, true);
            if (/\.(glsl|vsh|fsh|csh|gsh|tcs|tes|vert|frag|comp)$/i.test(f)) shaderFiles.push(f);
            else if (/\.json$/i.test(f)) jsonFiles.push(f);
        }
        const worldDirs = getWorldDirs();
        const propsPath = path.join(SHADERS, 'shaders.properties');
        const propsText = existsCached(propsPath) ? readCached(propsPath) : '';

        // 1. #include resolution & GLSL preprocessor #if/#endif balance
        if (isEnabled('includes')) {
        beginSection('includes', '1. GLSL #include & Preprocessor Balance');
        let includeCount = 0;

        for (const file of [...shaderFiles, ...jsonFiles]) {
            const raw = readCached(file);
            const lines = raw.split(/\r?\n/);
            for (let i = 0; i < lines.length; i++) {
                const line = lines[i];
                if (!line.includes('#include')) continue;
                const m = line.match(/^\s*#include\s+"([^"]+)"/);
                if (!m) continue;
                includeCount++;
                const inc = m[1];
                const target = inc.startsWith('/')
                    ? path.join(SHADERS, inc.slice(1))
                    : path.join(path.dirname(file), inc);
                if (!existsCached(target)) {
                    err(`${rel(file)}:${i + 1} missing #include "${inc}"`, rel(file), i + 1);
                }
            }

            if (!file.endsWith('.json')) {
                const hasComments = raw.includes('/*') || raw.includes('//');
                const stripped = hasComments ? raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '') : raw;
                const opens = stripped.includes('#') ? (stripped.match(/^\s*#\s*if(?:def|ndef)?\b/gm) || []).length : 0;
                const closes = stripped.includes('#') ? (stripped.match(/^\s*#\s*endif\b/gm) || []).length : 0;
                if (opens !== closes) {
                    err(`${rel(file)} unbalanced preprocessor directives (${opens} #if* vs ${closes} #endif)`, rel(file), null);
                }
                // Guard: never #ifdef WORLD_<FLAG> (flags are always defined as 0 or 1; must test == 1)
                if (stripped.includes('WORLD_')) {
                    const badIfdef = stripped.match(/^\s*#\s*ifn?def\s+(WORLD_(?:SKYBOX|CLOUDS|WEATHER|DAYCYCLE|SKYLIGHT|LIGHT|STARS|AETHER|SKYGROUND|VANILLAFOG))\b/m);
                    if (badIfdef) {
                        err(`${rel(file)} uses #ifdef/#ifndef on ${badIfdef[1]} (always defined as 0/1 — use "#if ${badIfdef[1]} == 1")`, rel(file), null);
                    }
                }
                // Guard: shared main/ and lib/ code must never read prefixed WORLD0_ / WORLDn1_ macros
                const relFile = rel(file);
                if ((relFile.startsWith('shaders/main/') || relFile.startsWith('shaders/lib/')) && !relFile.endsWith('/worldResolver.glsl') && stripped.includes('WORLD')) {
                    const badPref = stripped.match(/\b(WORLDn?\d+_[A-Z0-9_]+)\b/);
                    if (badPref) {
                        err(`${relFile} reads dimension-prefixed macro ${badPref[1]} directly (use unprefixed WORLD_* macro instead)`, relFile, null);
                    }
                }
                // Guard: gbuffers_line requires core GLSL profile
                if (relFile.endsWith('gbuffers_line.vsh') || relFile.endsWith('gbuffers_line.fsh')) {
                    if (/\/world-?\d+\/gbuffers_line\.(vsh|fsh)$/i.test(relFile)) {
                        const vm = stripped.match(/^\s*#version\s+([^\r\n]+)/m);
                        if (!vm || !/\bcore\b/i.test(vm[1])) {
                            err(`${relFile} must use GLSL core profile (#version 330 core), found "${vm ? vm[1].trim() : 'none'}"`, relFile, null);
                        }
                    }
                }
            }
        }
        endSection(`Checked ${includeCount} #include directives and #if/#endif balance across ${shaderFiles.length + jsonFiles.length} files.`);
        } else { addSkippedSection('includes', '1. GLSL #include & Preprocessor Balance'); }

        // 2. Dimension folder wrapper parity & dimension.properties
        if (isEnabled('worlds')) {
        beginSection('worlds', '2. Dimension Wrapper Parity & dimension.properties');
        const refWorld = cfg.referenceWorld && worldDirs.includes(cfg.referenceWorld) ? cfg.referenceWorld : worldDirs[0];
        let refWrapperCount = 0;

        if (refWorld) {
            const refDir = path.join(SHADERS, refWorld);
            const refWrappers = fs.readdirSync(refDir).filter((f) => isWorldWrapperFile(f, extraExts)).sort();
            refWrapperCount = refWrappers.length;
            const refSet = new Set(refWrappers);
            // Pre-normalize reference wrappers ONCE instead of re-reading 7x per scan
            const refNormMap = new Map();
            for (const f of refWrappers) {
                refNormMap.set(f, readCached(path.join(refDir, f)).replace(/\r\n/g, '\n'));
            }

            for (const w of worldDirs) {
                if (w === refWorld) continue;
                const wDir = path.join(SHADERS, w);
                const wWrappers = fs.readdirSync(wDir).filter((f) => isWorldWrapperFile(f, extraExts)).sort();
                const wSet = new Set(wWrappers);

                for (const f of refWrappers) {
                    if (!wSet.has(f)) {
                        err(`${w}/ is missing wrapper ${f} (present in ${refWorld}/)`, `shaders/${w}/${f}`, null);
                    } else {
                        const a = refNormMap.get(f);
                        const b = readCached(path.join(wDir, f)).replace(/\r\n/g, '\n');
                        if (a !== b) {
                            if (a.trimEnd() === b.trimEnd()) {
                                warn(`${w}/${f} differs from ${refWorld}/${f} (trailing newline only)`, `shaders/${w}/${f}`, null);
                            } else {
                                err(`${w}/${f} differs from ${refWorld}/${f}`, `shaders/${w}/${f}`, null);
                            }
                        }
                    }
                }
                for (const f of wWrappers) {
                    if (!refSet.has(f)) {
                        warn(`${w}/${f} does not exist in ${refWorld}/`, `shaders/${w}/${f}`, null);
                    }
                }
            }
        }

        const dimPropsPath = path.join(SHADERS, 'dimension.properties');
        if (fs.existsSync(dimPropsPath)) {
            const dimText = fs.readFileSync(dimPropsPath, 'utf8').replace(/\\\r?\n/g, ' ');
            const seenDimIds = new Map();
            for (const line of dimText.split(/\r?\n/)) {
                const dm = line.match(/^\s*dimension\.(world-?\d+)\s*=\s*(.+)$/);
                if (!dm) continue;
                const [, wFolder, rhs] = dm;
                if (!worldDirs.includes(wFolder)) {
                    err(`dimension.properties maps ${wFolder}, but shaders/${wFolder}/ does not exist`, 'shaders/dimension.properties', null);
                }
                for (const id of rhs.trim().split(/\s+/).filter(Boolean)) {
                    if (seenDimIds.has(id)) {
                        err(`dimension.properties duplicate dimension ID "${id}" (in ${seenDimIds.get(id)} and ${wFolder})`, 'shaders/dimension.properties', null);
                    } else {
                        seenDimIds.set(id, wFolder);
                    }
                }
            }
        }
        endSection(`Checked ${worldDirs.length} dimension folders (${refWrapperCount} wrappers each) and dimension.properties.`);
        } else { addSkippedSection('worlds', '2. Dimension Wrapper Parity & dimension.properties'); }

        // 3. Per-dimension world.glsl <-> worldResolver.glsl parity
        if (isEnabled('dimOptions')) {
        beginSection('dimOptions', '3. Per-Dimension Option Parity');
        const resolverPath = path.join(SHADERS, 'lib/dimension/worldResolver.glsl');
        let optionCount = 0;
        if (existsCached(resolverPath)) {
            const resolverText = readCached(resolverPath);
            const resolverSuffixes = [...resolverText.matchAll(/^#define\s+WORLD_([A-Z0-9_]+)\s+W_SYM\(_([A-Z0-9_]+)\)/gm)]
                .map((m) => m[2]);
            const resolverSet = new Set(resolverSuffixes);
            optionCount = resolverSet.size;

            const worldPrefixes = new Map();
            for (const w of worldDirs) {
                const wgPath = path.join(SHADERS, w, 'world.glsl');
                if (!existsCached(wgPath)) {
                    err(`${w}/world.glsl is missing`, `shaders/${w}/world.glsl`, null);
                    continue;
                }
                const text = readCached(wgPath);
                const idMatch = text.match(/^#define\s+WORLD_ID\s+(-?\d+)/m);
                const prefMatch = text.match(/^#define\s+WORLD_PREFIX\s+([A-Za-z0-9_]+)/m);
                if (!idMatch) err(`${w}/world.glsl missing WORLD_ID`, `shaders/${w}/world.glsl`, null);
                if (!prefMatch) {
                    err(`${w}/world.glsl missing WORLD_PREFIX`, `shaders/${w}/world.glsl`, null);
                    continue;
                }
                const prefix = prefMatch[1];
                if ([...worldPrefixes.values()].includes(prefix)) {
                    err(`Duplicate WORLD_PREFIX ${prefix} in ${w}/world.glsl`, `shaders/${w}/world.glsl`, null);
                }
                worldPrefixes.set(w, prefix);

                const definedSuffixes = new Set();
                const rx = new RegExp(`^#define\\s+${prefix}_([A-Z0-9_]+)\\b`, 'gm');
                for (const m of text.matchAll(rx)) definedSuffixes.add(m[1]);

                for (const s of resolverSet) {
                    if (!definedSuffixes.has(s)) err(`${w}/world.glsl missing ${prefix}_${s}`, `shaders/${w}/world.glsl`, null);
                }
                for (const s of definedSuffixes) {
                    if (!resolverSet.has(s)) warn(`${w}/world.glsl defines ${prefix}_${s} not mapped in worldResolver.glsl`, `shaders/${w}/world.glsl`, null);
                }
            }
        }
        endSection(`Checked ${optionCount} options across ${worldDirs.length} world.glsl files.`);
        } else { addSkippedSection('dimOptions', '3. Per-Dimension Option Parity'); }

        // 4. block.properties & entity.properties safety
        if (isEnabled('ids')) {
        beginSection('ids', '4. Block & Entity ID Safety');
        function parsePropertiesIds(propPath, kind, maxId) {
            const ids = new Map();
            const seenTokens = new Map();
            if (!existsCached(propPath)) return ids;
            const raw = readCached(propPath);
            // Guard: Iris .properties preprocessor does not support #elif / #else if and requires balanced #if/#endif
            if (/^\s*#\s*(?:elif|else\s+if)\b/m.test(raw)) {
                err(`${rel(propPath)} uses unsupported #elif/#else if directive`, rel(propPath), null);
            }
            const pOpens = (raw.match(/^\s*#\s*if(?:def|ndef)?\b/gm) || []).length;
            const pCloses = (raw.match(/^\s*#\s*endif\b/gm) || []).length;
            if (pOpens !== pCloses) {
                err(`${rel(propPath)} unbalanced preprocessor directives (${pOpens} #if* vs ${pCloses} #endif)`, rel(propPath), null);
            }
            const text = raw.replace(/\\\r?\n/g, ' ');
            for (const line of text.split(/\r?\n/)) {
                const m = line.match(/^\s*(?:block|entity)\.(\d+)\s*=\s*(.*)$/);
                if (!m) continue;
                const id = Number(m[1]);
                if (id > maxId) err(`${rel(propPath)} ID ${id} exceeds limit ${maxId}`, rel(propPath), null);
                if (ids.has(id)) err(`${rel(propPath)} duplicate ID ${id}`, rel(propPath), null);
                ids.set(id, true);
                for (const tok of m[2].trim().split(/\s+/).filter(Boolean)) {
                    if (seenTokens.has(tok) && seenTokens.get(tok) !== id) {
                        err(`${rel(propPath)} duplicate ${kind} "${tok}" in both ${kind}.${seenTokens.get(tok)} and ${kind}.${id}`, rel(propPath), null);
                    } else {
                        seenTokens.set(tok, id);
                    }
                    if (kind === 'block' && id >= 12600 && id <= 13399 && tok.startsWith('#')) {
                        err(`${rel(propPath)} block.${id} uses tag "${tok}" in complex per-pixel range 12600..13399`, rel(propPath), null);
                    }
                }
            }
            return ids;
        }
        const blockIds = parsePropertiesIds(path.join(SHADERS, 'block.properties'), 'block', 32767);
        const entityIds = parsePropertiesIds(path.join(SHADERS, 'entity.properties'), 'entity', 32767);

        // Guard: block.properties and entity.properties MUST NEVER share any numeric ID (clashes in integratedPBR.glsl!)
        for (const id of blockIds.keys()) {
            if (entityIds.has(id)) {
                err(`Cross-file iPBR ID clash: ID ${id} is defined in BOTH block.properties and entity.properties`, 'shaders/block.properties', null);
            }
        }

        for (const file of shaderFiles) {
            const text = readCached(file);
            if (text.includes('blockId') || text.includes('blockEntityId')) {
                for (const m of text.matchAll(/\b(?:blockId|blockEntityId)\s*(?:==|!=)\s*(\d{4,5})\b/g)) {
                    const id = Number(m[1]);
                    if (blockIds.size > 0 && !blockIds.has(id)) err(`${rel(file)} references undefined block ID ${id}`, rel(file), null);
                }
            }
            if (text.includes('entityId')) {
                for (const m of text.matchAll(/\bentityId\s*(?:==|!=)\s*(\d{4,5})\b/g)) {
                    const id = Number(m[1]);
                    if (entityIds.size > 0 && !entityIds.has(id)) err(`${rel(file)} references undefined entity ID ${id}`, rel(file), null);
                }
            }
        }
        endSection(`Checked ${blockIds.size} block IDs and ${entityIds.size} entity IDs (unique, no cross-file overlap, no tags in complex IDs).`);
        } else { addSkippedSection('ids', '4. Block & Entity ID Safety'); }

        // 5. shaders.properties & buffer contract checks
        if (isEnabled('contracts')) {
        beginSection('contracts', '5. Pipeline & Buffer Contracts');
        const finalPath = path.join(SHADERS, 'main/final.glsl');
        const finalText = existsCached(finalPath) ? readCached(finalPath) : '';

        if (/^\s*size\.buffer\.colortex0\s*=/m.test(propsText)) {
            err('shaders.properties resizes colortex0 (breaks depth on macOS!)', 'shaders/shaders.properties', null);
        }
        if (/^\s*#\s*(?:elif|else\s+if)\b/m.test(propsText)) {
            err('shaders.properties uses unsupported #elif/#else if directive (Iris does not support it)', 'shaders/shaders.properties', null);
        }
        const spOpens = (propsText.match(/^\s*#\s*if(?:def|ndef)?\b/gm) || []).length;
        const spCloses = (propsText.match(/^\s*#\s*endif\b/gm) || []).length;
        if (spOpens !== spCloses) {
            err(`shaders.properties unbalanced preprocessor directives (${spOpens} #if* vs ${spCloses} #endif)`, 'shaders/shaders.properties', null);
        }
        if (/^\s*const\s+bool\s+colortex[01]Clear\s*=\s*false/m.test(finalText)) {
            err('main/final.glsl disables colortex0 or colortex1 clear', 'shaders/main/final.glsl', null);
        }
        for (const m of propsText.matchAll(/^\s*program\.[^=]*(gbuffers_|deferred)[^=]*\.enabled\s*=/gm)) {
            err(`shaders.properties disables a gbuffers/deferred pass: ${m[0].trim()}`, 'shaders/shaders.properties', null);
        }

        const compWorlds = new Map();
        for (const m of propsText.matchAll(/^\s*program\.(world-?\d+)\/(composite\d*)\.enabled\s*=/gm)) {
            const [, w, comp] = m;
            if (!compWorlds.has(comp)) compWorlds.set(comp, new Set());
            compWorlds.get(comp).add(w);
        }
        for (const [comp, set] of compWorlds) {
            for (const w of worldDirs) {
                if (!set.has(w)) {
                    err(`shaders.properties missing ${comp}.enabled rule for ${w}`, 'shaders/shaders.properties', null);
                }
            }
        }
        // Check Iris options screen 2x8 layout cap (max 16 slots per screen so Iris never breaks layout)
        const propsUnwrappedScreens = propsText.replace(/\\\r?\n/g, ' ');
        const screenCols = new Map();
        for (const m of propsUnwrappedScreens.matchAll(/^\s*(screen(?:\.[A-Za-z0-9_]+)?)\.columns\s*=\s*(\d+)/gm)) {
            screenCols.set(m[1], Number(m[2]));
        }
        let screenCount = 0;
        const screenGraph = new Map(); // screenId ('ROOT' | name) -> subScreenIds[]
        for (const m of propsUnwrappedScreens.matchAll(/^\s*(screen(?:\.([A-Za-z0-9_]+))?)\s*=\s*(.+)$/gm)) {
            const [, screenKey, subName, rhs] = m;
            screenCount++;
            const cols = screenCols.get(screenKey) ?? 2;
            const maxSlots = cols * 8;
            const toks = rhs.trim().split(/\s+/).filter(Boolean);
            const slots = toks.length;
            if (slots > maxSlots) {
                err(`shaders.properties ${screenKey} has ${slots} slots (exceeds ${cols}x8 = ${maxSlots} max; Iris will break layout!)`, 'shaders/shaders.properties', null);
            }
            if (screenKey === 'screen.CONFIGURATION' && toks.includes('[DIM999]') && toks.includes('[BLOCK_LIGHT_COLOR]') && toks.length >= 4) {
                const tail = toks.slice(-4);
                if (tail[0] !== '<empty>' || tail[1] !== '<empty>' || tail[2] !== '[DIM999]' || tail[3] !== '[BLOCK_LIGHT_COLOR]') {
                    warn('shaders.properties screen.CONFIGURATION should end with "<empty> <empty> [DIM999] [BLOCK_LIGHT_COLOR]"', 'shaders/shaders.properties', null);
                }
            }
            const nodeId = subName || 'ROOT';
            const children = [];
            const seenChild = new Set();
            for (const tok of toks) {
                const subM = tok.match(/^\[([A-Za-z0-9_]+)\]$/);
                if (!subM) continue;
                if (seenChild.has(subM[1])) {
                    warn(`shaders.properties ${screenKey} references [${subM[1]}] more than once`, 'shaders/shaders.properties', null);
                }
                seenChild.add(subM[1]);
                children.push(subM[1]);
            }
            screenGraph.set(nodeId, children);
        }
        // BFS reachability from root screen: catch orphaned/unlinked screens after reorganizing into sub-groups
        if (screenGraph.has('ROOT')) {
            const reachable = new Set(['ROOT']);
            const queue = ['ROOT'];
            while (queue.length > 0) {
                const cur = queue.shift();
                for (const nxt of screenGraph.get(cur) || []) {
                    if (!reachable.has(nxt)) {
                        reachable.add(nxt);
                        queue.push(nxt);
                    }
                }
            }
            for (const id of screenGraph.keys()) {
                if (!reachable.has(id)) {
                    warn(`shaders.properties screen.${id} is unreachable from root screen (orphaned or missing [${id}] link on a parent screen)`, 'shaders/shaders.properties', null);
                }
            }
        }
        endSection(`Checked buffer rules, ${compWorlds.size} composite enable groups across ${worldDirs.length} dimensions, and ${screenCount} menu screens (<=2x8).`);
        } else { addSkippedSection('contracts', '5. Pipeline & Buffer Contracts'); }

        // 6. shaders.properties <-> en_US.lang parity & color code audit
        if (isEnabled('lang')) {
        beginSection('lang', '6. Localization (en_US.lang) Parity & Color Rules');
        const langPath = path.join(SHADERS, 'lang/en_US.lang');
        const langKeys = new Set();
        const profileOpts = new Set();

        if (existsCached(langPath)) {
            const langText = readCached(langPath);
            const profileSection = propsText.match(/## Profiles[\s\S]*?(?=## Main shader settings screen)/)?.[0] ?? '';
            for (const m of profileSection.matchAll(/(?<![A-Za-z0-9_.])!?([A-Za-z_][A-Za-z0-9_]*)(?::[^\s\\]+)?/g)) {
                const tok = m[1];
                if (!['profile', 'POTATO', 'LOW', 'MEDIUM', 'HIGH', 'ULTRA', 'Profiles'].includes(tok)) {
                    profileOpts.add(tok);
                }
            }

            const langLines = langText.split(/\r?\n/);
            for (let i = 0; i < langLines.length; i++) {
                const line = langLines[i];
                const km = line.match(/^\s*([A-Za-z0-9_.-]+)\s*=(.*)$/);
                if (!km) continue;
                const [, key, val] = km;
                langKeys.add(key);
                if (key.endsWith('.comment')) {
                    const opens = (val.match(/§[0-9a-f]/g) || []).length;
                    const closes = (val.match(/§r/g) || []).length;
                    if (opens !== closes) err(`en_US.lang:${i + 1} unbalanced § color tags in ${key}`, 'shaders/lang/en_US.lang', i + 1);
                    if (/§[aec]/.test(val) && key !== 'screen.DEBUG.comment') {
                        const opt = key.replace(/^(option|screen)\./, '').replace(/\.comment$/, '');
                        if (!profileOpts.has(opt)) {
                            err(`en_US.lang:${i + 1} performance color tag on non-profile option ${opt}`, 'shaders/lang/en_US.lang', i + 1);
                        }
                    }
                }
            }
            if (/[\r\n]$/.test(langText)) warn('en_US.lang has a trailing newline at EOF', 'shaders/lang/en_US.lang', null);

            const propsUnwrapped = propsText.replace(/\\\r?\n/g, ' ');
            const usedScreens = new Set();
            const referencedSubScreens = new Set();
            const usedOptions = new Set();
            const usedProfiles = new Set([...propsUnwrapped.matchAll(/^\s*profile\.([A-Za-z0-9_]+)\s*=/gm)].map((m) => m[1]));
            for (const m of propsUnwrapped.matchAll(/^\s*screen(?:\.([A-Za-z0-9_]+))?\s*=\s*(.+)$/gm)) {
                const [, screenName, rhs] = m;
                if (screenName) {
                    usedScreens.add(screenName);
                    if (!langKeys.has(`screen.${screenName}`)) err(`Missing screen.${screenName} in en_US.lang`, 'shaders/lang/en_US.lang', null);
                }
                for (const tok of rhs.trim().split(/\s+/)) {
                    if (!tok || tok === '<empty>' || tok === '<profile>') continue;
                    const subM = tok.match(/^\[([A-Za-z0-9_]+)\]$/);
                    if (subM) {
                        referencedSubScreens.add(subM[1]);
                        continue;
                    }
                    usedOptions.add(tok);
                    if (!langKeys.has(`option.${tok}`)) err(`Missing option.${tok} in en_US.lang (used on screen${screenName ? '.' + screenName : ''})`, 'shaders/lang/en_US.lang', null);
                }
            }
            for (const sub of referencedSubScreens) {
                if (!usedScreens.has(sub)) err(`Referenced sub-screen [${sub}] is not defined in shaders.properties`, 'shaders/shaders.properties', null);
                if (!langKeys.has(`screen.${sub}`)) err(`Missing screen.${sub} in en_US.lang (referenced as [${sub}])`, 'shaders/lang/en_US.lang', null);
            }
            // Reverse check: flag stale/orphaned keys in en_US.lang no longer used in shaders.properties
            for (const key of langKeys) {
                const km = key.match(/^(screen|option|value|profile|prefix|suffix)\.([A-Za-z0-9_.-]+)$/);
                if (!km) continue;
                const [, kind, rest] = km;
                if (kind === 'profile') {
                    const base = rest.replace(/\.comment$/, '');
                    if (base !== 'comment' && !usedProfiles.has(base)) warn(`Stale key in en_US.lang (unused profile): ${key}`, 'shaders/lang/en_US.lang', null);
                } else if (kind === 'screen') {
                    const base = rest.replace(/\.comment$/, '');
                    if (!usedScreens.has(base)) warn(`Stale key in en_US.lang (unused screen): ${key}`, 'shaders/lang/en_US.lang', null);
                } else if (kind === 'option') {
                    const base = rest.replace(/\.comment$/, '');
                    if (!usedOptions.has(base)) warn(`Stale key in en_US.lang (unused option): ${key}`, 'shaders/lang/en_US.lang', null);
                } else if (kind === 'value') {
                    const opt = rest.split('.')[0];
                    if (!usedOptions.has(opt)) warn(`Stale key in en_US.lang (unused option value): ${key}`, 'shaders/lang/en_US.lang', null);
                } else if ((kind === 'prefix' || kind === 'suffix') && !usedOptions.has(rest)) {
                    warn(`Stale key in en_US.lang (unused option ${kind}): ${key}`, 'shaders/lang/en_US.lang', null);
                }
            }
        }
        endSection(`Checked ${langKeys.size} en_US.lang keys (parity, stale keys, and ${profileOpts.size} profile-linked color rules).`);
        } else { addSkippedSection('lang', '6. Localization (en_US.lang) Parity & Color Rules'); }
    }

    // 7. Docs & SVG checks
    if (isEnabled('docs')) {
        beginSection('docs', '7. Documentation & Main Bus SVG');
        const docsDir = path.join(ROOT, '.docs');
        const docFiles = [
            path.join(ROOT, 'DOCUMENTATION.md'),
            path.join(ROOT, 'CONTRIBUTION.md'),
            ...(fs.existsSync(docsDir)
                ? fs.readdirSync(docsDir).filter((f) => f.endsWith('.md') && f !== 'LEGACY.md').map((f) => path.join(docsDir, f))
                : []),
        ].filter((p) => fs.existsSync(p));

        function getAnchors(filePath) {
            const stripped = readCached(filePath).replace(/```[\s\S]*?```/g, '');
            const anchors = new Set();
            const counts = new Map();
            for (const line of stripped.split(/\r?\n/)) {
                const hm = line.match(/^#{1,6}\s+(.+?)\s*$/);
                if (!hm) continue;
                const h = hm[1].trim().toLowerCase().replace(/`/g, '').replace(/[^a-z0-9\s-]/g, '').replace(/\s/g, '-');
                const c = counts.get(h) ?? 0;
                counts.set(h, c + 1);
                anchors.add(c === 0 ? h : `${h}-${c}`);
            }
            return anchors;
        }

        const anchorCache = new Map();
        for (const f of docFiles) {
            const text = readCached(f);
            if (/[\r\n]$/.test(text)) warn(`${rel(f)} has a trailing newline at EOF`, rel(f), null);
            if (f.includes(`${path.sep}.docs${path.sep}`)) {
                if (!/\*\*Scope\*\*:/.test(text) || !/\*\*Related Docs\*\*:/.test(text) || !/^## Contents\r?$/m.test(text)) {
                    err(`${rel(f)} missing standardized .docs/ header (Scope / Related Docs / ## Contents)`, rel(f), null);
                }
            }
            const stripped = text.replace(/```[\s\S]*?```/g, '');
            for (const m of stripped.matchAll(/!?\[[^\]]*\]\(([^)]+)\)/g)) {
                const target = m[1].trim();
                if (/^(https?:\/\/|mailto:)/.test(target)) continue;
                const [relPart, anc] = target.split('#', 2);
                const dest = relPart ? path.resolve(path.dirname(f), relPart) : f;
                if (!existsCached(dest)) {
                    err(`${rel(f)} broken link -> ${target}`, rel(f), null);
                    continue;
                }
                if (anc) {
                    if (!anchorCache.has(dest)) anchorCache.set(dest, getAnchors(dest));
                    if (!anchorCache.get(dest).has(anc.toLowerCase())) {
                        err(`${rel(f)} broken anchor -> ${target}`, rel(f), null);
                    }
                }
            }
        }

        const svgPath = path.join(ROOT, '.docs/assets/buffer-main-bus.svg');
        if (existsCached(docsDir)) {
            if (!existsCached(svgPath)) {
                err('Missing .docs/assets/buffer-main-bus.svg', '.docs/assets/buffer-main-bus.svg', null);
            } else {
                const svgText = readCached(svgPath);
                if (/[\r\n]$/.test(svgText)) warn('.docs/assets/buffer-main-bus.svg has a trailing newline at EOF', '.docs/assets/buffer-main-bus.svg', null);
                if (!/^<svg\b[^>]*viewBox="[^"]+"/.test(svgText.trim()) || !/<\/svg>\s*$/.test(svgText.trim())) {
                    err('.docs/assets/buffer-main-bus.svg is missing valid <svg viewBox="..."> ... </svg> root', '.docs/assets/buffer-main-bus.svg', null);
                }
            }
        }
        endSection(`Checked ${docFiles.length} active docs and main bus SVG.`);
    } else if (!skipDocs) {
        addSkippedSection('docs', '7. Documentation & Main Bus SVG');
    }

    const durationMs = Date.now() - startMs;
    const report = {
        timestamp: new Date().toISOString(),
        durationMs,
        ok: totalErrors === 0,
        errorCount: totalErrors,
        warningCount: totalWarnings,
        sections,
    };

    if (!silent) {
        console.log(`\n=== Summary: ${totalErrors} error(s), ${totalWarnings} warning(s) (${durationMs}ms) ===`);
    }
    return report;
}

// Run as CLI if executed directly
const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
    const skipDocs = process.argv.includes('--no-docs');
    const docsOnly = process.argv.includes('--docs-only');
    const asJson = process.argv.includes('--json');
    const report = runValidation({ rootDir: process.cwd(), skipDocs, docsOnly, silent: asJson });
    if (asJson) {
        console.log(JSON.stringify(report, null, 2));
    }
    process.exit(report.ok ? 0 : 1);
}