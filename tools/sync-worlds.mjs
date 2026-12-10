#!/usr/bin/env node
/**
 * Super Duper Vanilla (and any multi-world Iris shaderpack) —
 * Dimension Support Creator, Program Promoter (world -> main + all worlds), & Wrapper Syncer.
 *
 * Safe dry-run by default! Pass --apply to write files.
 *
 * Usage:
 *   # 1. Check / sync wrapper parity across all world-X/ folders (world0 -> all others)
 *   node tools/sync-worlds.mjs --check
 *   node tools/sync-worlds.mjs --apply
 *
 *   # 2. Mirror & promote a new program created in ANY dimension folder -> all other worlds + main/
 *   node tools/sync-worlds.mjs --promote <programName> [--from world0] [--apply]
 *   node tools/sync-worlds.mjs --mirror [<programName>] [--from world0] [--apply]
 *
 *   # 3. Create full end-to-end support for a new dimension (folder + world.glsl + dimension.properties + shaders.properties + en_US.lang)
 *   node tools/sync-worlds.mjs --add-dimension world5 --id 5 --prefix WORLD5 --name "Aether" --dim-ids "aether:the_aether" [--from world0] [--apply]
 */

import fs from 'node:fs';
import path from 'node:path';
import {
    parseArgs,
    loadPackConfig,
    isWorldWrapperFile,
    getMainIncludePath,
    renderWrapperSource,
    renderMainSource,
} from './lib/pack-config.mjs';

const { flags } = parseArgs(process.argv.slice(2));

if (flags.help || flags.h) {
    console.log(`Usage:
  1. Check or sync all wrappers from reference world (default world0) to every other world*/:
     node tools/sync-worlds.mjs [--check | --apply]

  2. Mirror/promote a new program created in a dimension folder -> all other worlds + main/:
     node tools/sync-worlds.mjs --promote <programName> [--from world0] [--rendertargets 0] [--apply]
     node tools/sync-worlds.mjs --mirror [<programName>] [--from world0] [--apply]

  3. Create full new dimension support (folder, world.glsl, dimension.properties, shaders.properties, en_US.lang):
     node tools/sync-worlds.mjs --add-dimension <worldN> [--id <N>] [--prefix <WORLD_PREFIX>] \\
       --name "<Display Name>" [--in-name "<in the ...>"] [--dim-ids "<mod:dim1 mod:dim2>"] \\
       [--move-dim-ids] [--from world0] [--parent-screen CONFIGURATION] [--apply]

  4. Move / renumber an existing dimension (e.g. world2 -> world-5; updates folder, world.glsl, properties, lang):
     node tools/sync-worlds.mjs --move-dimension <oldWorld> --to <newWorld> [--id <N>] [--prefix <P>] [--force] [--apply]

  5. Delete a dimension cleanly (folder, dimension.properties, shaders.properties, en_US.lang):
     node tools/sync-worlds.mjs --delete-dimension <worldN> [--reassign-dim-ids <targetWorld>] [--force] [--apply]`);
    process.exit(0);
}

const apply = Boolean(flags.apply);
const force = Boolean(flags.force);
const cfg = loadPackConfig(process.cwd(), flags);
const SHADERS = cfg.shadersDir;
const STAGE_EXTS = ['vsh', 'fsh', 'gsh', 'tcs', 'tes', 'csh'];
const refWorld = String(flags.from || cfg.referenceWorld || 'world0');

function getWrappers(worldName) {
    const dir = path.join(SHADERS, worldName);
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir)
        .filter((f) => isWorldWrapperFile(f, cfg.extraWrapperExts))
        .sort();
}

function detectEol(text) {
    return text.includes('\r\n') ? '\r\n' : '\n';
}

function escapeRx(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Formats a CONFIGURATION-style screen where [DIM999] [BLOCK_LIGHT_COLOR] stay pinned
 * on the final row, separated from main dimension buttons by <empty> <empty>.
 * Returns { text, totalSlots } or null if the screen does not use the pinned footer.
 */
function formatPinnedConfigScreen(screenBlock, eol, mutateMainFn) {
    const headerMatch = screenBlock.match(/^([ \t]*screen\.[A-Za-z0-9_]+\s*=)/);
    if (!headerMatch) return null;
    const baseIndent = (headerMatch[1].match(/^([ \t]*)/) || ['', ''])[1];
    const rowIndent = `${baseIndent}    `;
    const tokens = screenBlock
        .slice(headerMatch[1].length)
        .replace(/\\\r?\n/g, ' ')
        .trim()
        .split(/\s+/)
        .filter(Boolean);

    const footerIdx = tokens.findIndex((t, i) => t === '[DIM999]' && tokens[i + 1] === '[BLOCK_LIGHT_COLOR]');
    if (footerIdx === -1) return null;

    const mainTokens = tokens.slice(0, footerIdx).filter((t) => t !== '<empty>');
    const nextMain = mutateMainFn(mainTokens);
    const rows = [];
    for (let i = 0; i < nextMain.length; i += 2) {
        const a = nextMain[i];
        const b = nextMain[i + 1] || '<empty>';
        rows.push(`${rowIndent}${a} ${b}`);
    }
    rows.push(`${rowIndent}<empty> <empty>`);
    rows.push(`${rowIndent}[DIM999] [BLOCK_LIGHT_COLOR]`);

    const totalSlots = rows.length * 2;
    const body = rows.map((r, idx) => (idx < rows.length - 1 ? `${r} \\` : r)).join(eol);
    return { text: `${headerMatch[1]} \\${eol}${body}`, totalSlots };
}

function scanExistingDimensions() {
    const folders = new Set(cfg.worldDirs);
    const byFolder = new Map();
    const byId = new Map();
    const byPrefix = new Map();

    for (const w of cfg.worldDirs) {
        const wgPath = path.join(SHADERS, w, 'world.glsl');
        let id = (w.match(/^world(-?\d+)$/) || [])[1] || null;
        let prefix = id !== null ? `WORLD${id.replace('-', 'n')}` : null;
        if (fs.existsSync(wgPath)) {
            const txt = fs.readFileSync(wgPath, 'utf8');
            const idm = txt.match(/^#define\s+WORLD_ID\s+(-?\d+)/m);
            const pm = txt.match(/^#define\s+WORLD_PREFIX\s+([A-Za-z0-9_]+)/m);
            if (idm) id = idm[1];
            if (pm) prefix = pm[1];
        }
        const dimTag = id !== null ? id.replace('-', 'n') : null;
        byFolder.set(w, { id, prefix, dimTag });
        if (id !== null) byId.set(id, w);
        if (prefix) byPrefix.set(prefix, w);
    }

    const propsDimEntries = new Set();
    const dimPropsPath = path.join(SHADERS, 'dimension.properties');
    if (fs.existsSync(dimPropsPath)) {
        const txt = fs.readFileSync(dimPropsPath, 'utf8');
        for (const m of txt.matchAll(/^\s*dimension\.(world-?\d+)\s*=/gm)) {
            propsDimEntries.add(m[1]);
        }
    }

    const propsScreens = new Set();
    const propsPath = path.join(SHADERS, 'shaders.properties');
    if (fs.existsSync(propsPath)) {
        const txt = fs.readFileSync(propsPath, 'utf8');
        for (const m of txt.matchAll(/^\s*screen\.DIM([A-Za-z0-9]+)\s*=/gm)) {
            propsScreens.add(m[1]);
        }
    }

    const langScreens = new Set();
    const langPath = path.join(SHADERS, 'lang/en_US.lang');
    if (fs.existsSync(langPath)) {
        const txt = fs.readFileSync(langPath, 'utf8');
        for (const m of txt.matchAll(/^\s*screen\.DIM([A-Za-z0-9]+)\s*=/gm)) {
            langScreens.add(m[1]);
        }
    }

    return { folders, byFolder, byId, byPrefix, propsDimEntries, propsScreens, langScreens };
}

function assertTargetDimensionFree(folder, worldId, worldPrefix, dimTag, excludeFolder = null) {
    const state = scanExistingDimensions();
    const conflicts = [];

    if (folder !== excludeFolder && (state.folders.has(folder) || fs.existsSync(path.join(SHADERS, folder)))) {
        conflicts.push(`Folder shaders/${folder}/ already exists`);
    }
    const existingIdOwner = state.byId.get(worldId);
    if (existingIdOwner && existingIdOwner !== excludeFolder) {
        conflicts.push(`WORLD_ID ${worldId} is already used by shaders/${existingIdOwner}/world.glsl`);
    }
    const existingPrefOwner = state.byPrefix.get(worldPrefix);
    if (existingPrefOwner && existingPrefOwner !== excludeFolder) {
        conflicts.push(`WORLD_PREFIX ${worldPrefix} is already used by shaders/${existingPrefOwner}/world.glsl`);
    }
    if (folder !== excludeFolder && state.propsDimEntries.has(folder)) {
        conflicts.push(`dimension.${folder} is already mapped in shaders/dimension.properties`);
    }
    const excludeTag = excludeFolder ? state.byFolder.get(excludeFolder)?.dimTag : null;
    if (dimTag !== excludeTag && state.propsScreens.has(dimTag)) {
        conflicts.push(`screen.DIM${dimTag} already exists in shaders/shaders.properties`);
    }
    if (dimTag !== excludeTag && state.langScreens.has(dimTag)) {
        conflicts.push(`screen.DIM${dimTag} already exists in shaders/lang/en_US.lang`);
    }

    const folderIdMatch = folder.match(/^world(-?\d+)$/);
    if (folderIdMatch && folderIdMatch[1] !== worldId && !force) {
        conflicts.push(`Folder "${folder}" implies WORLD_ID ${folderIdMatch[1]}, but --id ${worldId} was given (pass --force to override)`);
    }

    if (conflicts.length > 0) {
        console.error(`\n[GUARD] Refusing operation — target dimension "${folder}" (ID=${worldId}, prefix=${worldPrefix}) has collision(s):`);
        for (const c of conflicts) console.error(`  - ${c}`);
        process.exit(1);
    }
}

function scanLeftoverRefs(oldFolder, oldId, oldPrefix, oldDimTag) {
    const glslHits = [];
    function walk(dir) {
        if (!fs.existsSync(dir)) return;
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) {
                if (full === path.join(SHADERS, oldFolder)) continue;
                walk(full);
            } else if (/\.(glsl|vsh|fsh|csh|gsh)$/i.test(entry.name)) {
                const txt = fs.readFileSync(full, 'utf8');
                const idRx = new RegExp(`\\bWORLD_ID\\s*(?:==|!=)\\s*${escapeRx(oldId)}\\b`);
                const prefRx = new RegExp(`\\b${escapeRx(oldPrefix)}_`);
                if (idRx.test(txt) || prefRx.test(txt)) {
                    glslHits.push(path.relative(cfg.rootDir, full).replace(/\\/g, '/'));
                }
            }
        }
    }
    walk(SHADERS);

    const docHits = [];
    const docPaths = [
        path.join(cfg.rootDir, 'DOCUMENTATION.md'),
        ...(fs.existsSync(path.join(cfg.rootDir, '.docs'))
            ? fs.readdirSync(path.join(cfg.rootDir, '.docs'))
                .filter((f) => f.endsWith('.md') && f !== 'LEGACY.md')
                .map((f) => path.join(cfg.rootDir, '.docs', f))
            : []),
    ].filter((p) => fs.existsSync(p));
    const docRx = new RegExp(`\\b(${escapeRx(oldFolder)}|${escapeRx(oldPrefix)}|DIM${escapeRx(oldDimTag)})\\b`);
    for (const dp of docPaths) {
        if (docRx.test(fs.readFileSync(dp, 'utf8'))) {
            docHits.push(path.relative(cfg.rootDir, dp).replace(/\\/g, '/'));
        }
    }

    if (glslHits.length > 0) {
        console.log('\n  [NOTE] GLSL file(s) reference old WORLD_ID / prefix (review manually):');
        for (const h of glslHits) console.log(`    - ${h}`);
    }
    if (docHits.length > 0) {
        console.log('\n  [NOTE] Documentation file(s) mention this dimension (not auto-edited):');
        for (const h of docHits) console.log(`    - ${h}`);
    }
}

// ============================================================================
// MODE 1: --add-dimension (Full end-to-end new dimension creation)
// ============================================================================
if (flags['add-dimension']) {
    const folder = String(flags['add-dimension']);
    const idMatch = folder.match(/^world(-?\d+)$/);
    const worldId = String(flags.id ?? (idMatch ? idMatch[1] : ''));
    const dimTag = worldId.replace('-', 'n');
    const worldPrefix = String(flags.prefix || `WORLD${dimTag}`);
    const displayName = String(flags.name || `Dimension ${worldId}`);
    const inName = String(flags['in-name'] || `the ${displayName}`);
    const dimIds = flags['dim-ids'] ? String(flags['dim-ids']) : null;
    const parentScreen = String(flags['parent-screen'] || 'CONFIGURATION');

    if (!/^world-?\d+$/.test(folder) || !/^-?\d+$/.test(worldId) || !/^[A-Za-z0-9_]+$/.test(worldPrefix)) {
        console.error('Error: Invalid folder, --id, or --prefix. Example: --add-dimension world-5 --id -5 --prefix WORLDn5 --name "Undergarden" --dim-ids "undergarden:undergarden"');
        process.exit(1);
    }

    const srcDir = path.join(SHADERS, refWorld);
    const destDir = path.join(SHADERS, folder);
    if (!fs.existsSync(srcDir)) {
        console.error(`Error: Source template folder shaders/${refWorld} not found.`);
        process.exit(1);
    }

    // Preflight collision guards (BEFORE writing anything to disk!)
    assertTargetDimensionFree(folder, worldId, worldPrefix, dimTag);

    const dimPropsPath = path.join(SHADERS, 'dimension.properties');
    const moveDimIds = Boolean(flags['move-dim-ids']);
    let dimPropsUpdated = null;
    let detachedSummary = null;

    if (fs.existsSync(dimPropsPath) && dimIds) {
        let text = fs.readFileSync(dimPropsPath, 'utf8');
        const eol = detectEol(text);
        const requestedIds = dimIds.trim().split(/\s+/).filter(Boolean);

        const collisions = [];
        const lines = text.split(/\r?\n/);
        let curWorld = null;
        for (let i = 0; i < lines.length; i++) {
            const trimmed = lines[i].trim();
            if (!trimmed || trimmed.startsWith('#')) {
                curWorld = null;
                continue;
            }
            const dm = lines[i].match(/^\s*dimension\.(world-?\d+)\s*=\s*(.*)$/);
            const rhs = dm ? dm[2] : (curWorld ? lines[i] : '');
            if (dm) curWorld = dm[1];
            const cleanRhs = rhs.replace(/\\\s*$/, '');
            const toks = cleanRhs.trim().split(/\s+/).filter(Boolean);
            for (const req of requestedIds) {
                if (toks.includes(req) && curWorld && curWorld !== folder) {
                    collisions.push({ dimId: req, existingWorld: curWorld, lineIdx: i });
                }
            }
            if (!/\\\s*$/.test(lines[i])) curWorld = null;
        }

        if (collisions.length > 0 && !moveDimIds) {
            console.error(`\n[CONFLICT] dimension.properties already maps:`);
            for (const c of collisions) {
                console.error(`  - "${c.dimId}" is currently mapped to ${c.existingWorld} (line ${c.lineIdx + 1})`);
            }
            console.error('Re-run with --move-dim-ids to detach those ID(s) from the old dimension automatically.');
            process.exit(1);
        }

        if (collisions.length > 0 && moveDimIds) {
            const outLines = [...lines];
            for (const c of collisions) {
                const hadCont = /\\\s*$/.test(outLines[c.lineIdx]);
                const body = outLines[c.lineIdx].replace(/\\\s*$/, '');
                const rx = new RegExp(`(^|\\s)${escapeRx(c.dimId)}(?=\\s|$)`, 'g');
                const cleaned = body.replace(rx, ' ').replace(/\s{2,}/g, ' ').trimEnd();
                const isContinuationLine = !/^\s*dimension\./.test(cleaned);
                if (isContinuationLine && cleaned.trim() === '') {
                    outLines[c.lineIdx] = null;
                    if (!hadCont) {
                        for (let p = c.lineIdx - 1; p >= 0; p--) {
                            if (outLines[p] !== null) {
                                outLines[p] = outLines[p].replace(/\s*\\\s*$/, '');
                                break;
                            }
                        }
                    }
                } else {
                    outLines[c.lineIdx] = hadCont ? `${cleaned} \\` : cleaned;
                }
            }
            text = outLines.filter((l) => l !== null).join(eol);
            detachedSummary = collisions.map((c) => `${c.dimId} (from ${c.existingWorld})`).join(', ');
        }

        const entry = `# ${displayName}${eol}    dimension.${folder} = ${dimIds}${eol}`;
        dimPropsUpdated = text.includes('# Wildcard Dimension')
            ? text.replace('# Wildcard Dimension', `${entry}# Wildcard Dimension`)
            : `${text.trimEnd()}${eol}${entry}`.replace(/[\r\n]+$/, '');
    }

    const srcWrappers = getWrappers(refWorld);
    console.log(`Mode: ${apply ? 'APPLY' : 'DRY RUN'} | Creating dimension ${folder} (ID=${worldId}, prefix=${worldPrefix}, name="${displayName}", template=${refWorld})`);

    // 1. Create folder + mirrored wrappers + world.glsl
    const srcWorldGlslPath = path.join(srcDir, 'world.glsl');
    let newWorldGlsl = null;
    if (fs.existsSync(srcWorldGlslPath)) {
        const srcText = fs.readFileSync(srcWorldGlslPath, 'utf8');
        const srcPrefMatch = srcText.match(/^#define\s+WORLD_PREFIX\s+([A-Za-z0-9_]+)/m);
        const srcPrefix = srcPrefMatch ? srcPrefMatch[1] : 'WORLD0';
        newWorldGlsl = srcText
            .replace(/^#define\s+WORLD_ID\s+\S+/m, `#define WORLD_ID ${worldId}`)
            .replace(/^#define\s+WORLD_PREFIX\s+\S+/m, `#define WORLD_PREFIX ${worldPrefix}`)
            .replace(new RegExp(`\\b${srcPrefix}_`, 'g'), `${worldPrefix}_`);
    }

    console.log(`  1. Folder shaders/${folder}/: ${srcWrappers.length} wrappers${newWorldGlsl ? ' + world.glsl' : ''}`);
    if (apply) {
        fs.mkdirSync(destDir, { recursive: true });
        for (const f of srcWrappers) fs.copyFileSync(path.join(srcDir, f), path.join(destDir, f));
        if (newWorldGlsl) fs.writeFileSync(path.join(destDir, 'world.glsl'), newWorldGlsl, 'utf8');
    }

    // 2. Write dimension.properties update
    if (dimPropsUpdated !== null) {
        if (detachedSummary) console.log(`  2a. Detached ${detachedSummary} in shaders/dimension.properties`);
        console.log(`  2b. shaders/dimension.properties: insert dimension.${folder} = ${dimIds}`);
        if (apply) fs.writeFileSync(dimPropsPath, dimPropsUpdated, 'utf8');
    } else if (!dimIds) {
        console.log(`  2. shaders/dimension.properties: skipped (pass --dim-ids "mod:dim_id" to auto-register)`);
    }

    // 3. Update shaders/shaders.properties (composite enables + DIM screens + sliders + parent screen button)
    const propsPath = path.join(SHADERS, 'shaders.properties');
    if (fs.existsSync(propsPath)) {
        let propsText = fs.readFileSync(propsPath, 'utf8');
        const eol = detectEol(propsText);
        let enableAdds = 0;

        // 3a. Mirror program.world0/composite*.enabled -> program.<folder>/composite*.enabled
        propsText = propsText.replace(
            /^([ \t]*)program\.world0\/(composite\d*\.enabled\s*=\s*[^\r\n]+)$/gm,
            (line, indent, rest) => {
                enableAdds++;
                return `${line}${eol}${indent}program.${folder}/${rest}`;
            },
        );

        // 3b. Clone screen.DIM0 + all screen.DIM0_* blocks before screen.DIM999 (pack-agnostic)
        const propsLines = propsText.split(/\r?\n/);
        let dim0Start = -1;
        let dim0End = -1;
        for (let i = 0; i < propsLines.length; i++) {
            const line = propsLines[i];
            if (dim0Start === -1 && /^\s*screen\.DIM0\s*=/.test(line)) {
                dim0Start = i;
                if (i > 0 && /^\s*#.*Overworld/i.test(propsLines[i - 1])) dim0Start = i - 1;
            }
            if (dim0Start !== -1) {
                if (/^\s*screen\.(?!DIM0(?:_|\s*=))/.test(line) || /^\s*##\s+/.test(line)) {
                    break;
                }
                if (/\b(?:DIM0(?:_|\b)|WORLD0_)/.test(line) || (dim0End >= dim0Start && /^\s*screen\.DIM0/.test(propsLines[dim0End]))) {
                    dim0End = i;
                }
            }
        }
        // Extend through any trailing continuation lines of the last DIM0 screen
        while (dim0End >= 0 && dim0End + 1 < propsLines.length && /\\\s*$/.test(propsLines[dim0End])) {
            dim0End++;
        }
        const dim0Block = dim0Start !== -1 && dim0End >= dim0Start ? propsLines.slice(dim0Start, dim0End + 1).join(eol) : null;
        let screensAdded = false;
        if (dim0Block && !propsText.includes(`screen.DIM${dimTag} =`)) {
            const newBlock = dim0Block
                .replace(/Overworld Settings Screen/g, `${displayName} Settings Screen`)
                .replace(/\bDIM0\b/g, `DIM${dimTag}`)
                .replace(/\bDIM0_/g, `DIM${dimTag}_`)
                .replace(/\bWORLD0_/g, `${worldPrefix}_`);
            const anchor = propsText.match(/[ \t]*# Wildcard dimension Settings Screen/i) ||
                propsText.match(/^[ \t]*screen\.DIM999\s*=/m);
            if (anchor) {
                propsText = propsText.replace(anchor[0], `${newBlock}${eol}${eol}${anchor[0]}`);
                screensAdded = true;
            }
        }

        // 3c. Add [DIM<tag>] button to parent screen (CONFIGURATION pins [DIM999] [BLOCK_LIGHT_COLOR] last with <empty> <empty> separator; enforces 2x8 cap)
        let buttonAdded = false;
        const pLines = propsText.split(/\r?\n/);
        const parentStartRx = new RegExp(`^[ \\t]*screen\\.${parentScreen}\\s*=`);
        let pStart = pLines.findIndex((l) => parentStartRx.test(l));
        if (pStart !== -1) {
            let pEnd = pStart;
            while (pEnd + 1 < pLines.length && /\\\s*$/.test(pLines[pEnd])) pEnd++;
            const origBlock = pLines.slice(pStart, pEnd + 1).join(eol);
            if (!origBlock.includes(`[DIM${dimTag}]`)) {
                const pinned = formatPinnedConfigScreen(origBlock, eol, (main) => [...main, `[DIM${dimTag}]`]);
                if (pinned) {
                    if (pinned.totalSlots > 16 && !force) {
                        console.error(`[GUARD] Adding [DIM${dimTag}] to screen.${parentScreen} would exceed the 2x8 (16-slot) Iris menu cap (${pinned.totalSlots} slots). Group dimensions into a sub-screen or pass --force.`);
                        process.exit(1);
                    }
                    propsText = propsText.replace(origBlock, pinned.text);
                    buttonAdded = true;
                } else {
                    const existingSlots = origBlock.replace(/^[^=]+=/, '').replace(/\\\r?\n/g, ' ').trim().split(/\s+/).filter(Boolean).length;
                    if (existingSlots + 1 > 16 && !force) {
                        console.error(`[GUARD] Adding [DIM${dimTag}] to screen.${parentScreen} would exceed the 2x8 (16-slot) Iris menu cap (${existingSlots + 1} slots). Pick another --parent-screen or group dimensions into a sub-screen (or pass --force).`);
                        process.exit(1);
                    }
                    const replacement = `${origBlock} \\${eol}        [DIM${dimTag}]`;
                    propsText = propsText.replace(origBlock, replacement);
                    buttonAdded = true;
                }
            }
        }

        // 3d. Clone WORLD0_ slider line(s) inside ## Sliders section (pack-agnostic)
        let slidersAdded = false;
        const slidersIdx = propsText.indexOf('## Sliders');
        if (slidersIdx !== -1) {
            const sliderSection = propsText.slice(slidersIdx);
            const sliderMatch = sliderSection.match(/^([ \t]*WORLD0_[A-Z0-9_]+[^\r\n]*)$/m);
            if (sliderMatch && !sliderSection.includes(`${worldPrefix}_`)) {
                const srcLine = sliderMatch[1];
                const hadCont = /\\\s*$/.test(srcLine);
                const baseLine = srcLine.replace(/\s*\\\s*$/, '');
                const newSliderLine = baseLine.replace(/\bWORLD0_/g, `${worldPrefix}_`) + (hadCont ? ' \\' : '');
                propsText = propsText.slice(0, slidersIdx) +
                    sliderSection.replace(srcLine, `${baseLine} \\${eol}${newSliderLine}`);
                slidersAdded = true;
            }
        }

        console.log(`  3. shaders/shaders.properties: +${enableAdds} composite enable(s), screens=${screensAdded}, button=${buttonAdded} (${parentScreen}), sliders=${slidersAdded}`);
        if (apply) fs.writeFileSync(propsPath, propsText, 'utf8');
    }

    // 4. Update shaders/lang/en_US.lang (clone DIM0 block before screen.DIM999, pack-agnostic)
    const langPath = path.join(SHADERS, 'lang/en_US.lang');
    if (fs.existsSync(langPath)) {
        const langText = fs.readFileSync(langPath, 'utf8');
        const eol = detectEol(langText);
        const lLines = langText.split(/\r?\n/);
        let lStart = -1;
        let lEnd = -1;
        for (let i = 0; i < lLines.length; i++) {
            const line = lLines[i];
            if (lStart === -1 && /^\s*screen\.DIM0\s*=/.test(line)) {
                lStart = i;
            }
            if (lStart !== -1) {
                if (/^\s*screen\.(?!DIM0(?:_|\.comment|\s*=))/.test(line)) break;
                if (/\b(?:DIM0(?:_|\b)|WORLD0_)/.test(line)) lEnd = i;
            }
        }
        const dim0LangBlock = lStart !== -1 && lEnd >= lStart ? lLines.slice(lStart, lEnd + 1).join(eol) : null;
        const dim999Anchor = langText.match(/^[ \t]*screen\.DIM999\s*=/m);
        if (dim0LangBlock && dim999Anchor && !langText.includes(`screen.DIM${dimTag} =`)) {
            const newLangBlock = dim0LangBlock
                .replace(/\bDIM0\b/g, `DIM${dimTag}`)
                .replace(/\bDIM0_/g, `DIM${dimTag}_`)
                .replace(/\bWORLD0_/g, `${worldPrefix}_`)
                .replace(/Overworld settings/g, `${displayName} settings`)
                .replace(/the Overworld/g, inName);
            const updatedLang = langText.replace(dim999Anchor[0], `${newLangBlock}${eol}${eol}${dim999Anchor[0]}`);
            console.log(`  4. shaders/lang/en_US.lang: cloned DIM${dimTag} screens & ${worldPrefix}_* labels/comments`);
            if (apply) fs.writeFileSync(langPath, updatedLang, 'utf8');
        }
        // Warn if another dimension's tooltip mentions this dimension name (e.g., Nether mentioning Undergarden)
        const mentions = [];
        const langLines = langText.split(/\r?\n/);
        const nameRx = new RegExp(displayName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
        for (let i = 0; i < langLines.length; i++) {
            if (langLines[i].includes('.comment') && nameRx.test(langLines[i])) {
                mentions.push(`en_US.lang:${i + 1} (${langLines[i].trim().slice(0, 90)})`);
            }
        }
        if (mentions.length > 0) {
            console.log('\n  [NOTE] Existing en_US.lang tooltip(s) mention this dimension (review/update manually):');
            for (const m of mentions) console.log(`    - ${m}`);
        }
    }

    if (!apply) {
        console.log('\n[DRY RUN] No files were modified. Re-run with --apply to create full dimension support.');
    } else {
        console.log('\nDone! Run "node tools/validate-pack.mjs" to verify the new dimension.');
    }
    process.exit(0);
}

// ============================================================================
// MODE 1B: --move-dimension <oldWorld> --to <newWorld>
// ============================================================================
if (flags['move-dimension']) {
    const oldFolder = String(flags['move-dimension']);
    const newFolder = flags.to ? String(flags.to) : null;

    if (!newFolder || !/^world-?\d+$/.test(oldFolder) || !/^world-?\d+$/.test(newFolder)) {
        console.error('Error: Usage: node tools/sync-worlds.mjs --move-dimension <oldWorld> --to <newWorld> [--id <N>] [--prefix <P>] [--apply]');
        process.exit(1);
    }
    if (oldFolder === newFolder) {
        console.error(`Error: Source and destination are identical (${oldFolder}).`);
        process.exit(1);
    }
    if ((oldFolder === 'world0' || oldFolder === 'world999') && !force) {
        console.error(`[GUARD] Refusing to move protected dimension "${oldFolder}" (pass --force to override).`);
        process.exit(1);
    }

    const oldDir = path.join(SHADERS, oldFolder);
    const newDir = path.join(SHADERS, newFolder);
    if (!fs.existsSync(oldDir)) {
        console.error(`[GUARD] Source dimension folder shaders/${oldFolder}/ does not exist.`);
        process.exit(1);
    }

    const state = scanExistingDimensions();
    const oldMeta = state.byFolder.get(oldFolder) || {};
    const oldId = oldMeta.id ?? oldFolder.match(/^world(-?\d+)$/)[1];
    const oldDimTag = oldMeta.dimTag ?? oldId.replace('-', 'n');
    const oldPrefix = oldMeta.prefix ?? `WORLD${oldDimTag}`;

    const newIdMatch = newFolder.match(/^world(-?\d+)$/);
    const newId = String(flags.id ?? newIdMatch[1]);
    const newDimTag = newId.replace('-', 'n');
    const newPrefix = String(flags.prefix || `WORLD${newDimTag}`);

    if (!/^-?\d+$/.test(newId) || !/^[A-Za-z0-9_]+$/.test(newPrefix)) {
        console.error(`Error: Invalid --id "${newId}" or --prefix "${newPrefix}".`);
        process.exit(1);
    }

    // Strict preflight collision guards (e.g. blocks moving into world-2 if it already exists!)
    assertTargetDimensionFree(newFolder, newId, newPrefix, newDimTag, oldFolder);

    console.log(`Mode: ${apply ? 'APPLY' : 'DRY RUN'} | Moving dimension ${oldFolder} -> ${newFolder}`);
    console.log(`  ID: ${oldId} -> ${newId} | Prefix: ${oldPrefix} -> ${newPrefix} | Screen: DIM${oldDimTag} -> DIM${newDimTag}`);

    // 1. Rename folder + update world.glsl
    const oldWgPath = path.join(oldDir, 'world.glsl');
    let newWorldGlsl = null;
    if (fs.existsSync(oldWgPath)) {
        const srcText = fs.readFileSync(oldWgPath, 'utf8');
        newWorldGlsl = srcText
            .replace(/^#define\s+WORLD_ID\s+\S+/m, `#define WORLD_ID ${newId}`)
            .replace(/^#define\s+WORLD_PREFIX\s+\S+/m, `#define WORLD_PREFIX ${newPrefix}`)
            .replace(new RegExp(`\\b${escapeRx(oldPrefix)}_`, 'g'), `${newPrefix}_`);
    }
    console.log(`  1. Rename shaders/${oldFolder}/ -> shaders/${newFolder}/${newWorldGlsl ? ' & update world.glsl' : ''}`);
    if (apply) {
        fs.renameSync(oldDir, newDir);
        if (newWorldGlsl !== null) {
            fs.writeFileSync(path.join(newDir, 'world.glsl'), newWorldGlsl, 'utf8');
        }
    }

    // 2. Update shaders/dimension.properties
    const dimPropsPath = path.join(SHADERS, 'dimension.properties');
    if (fs.existsSync(dimPropsPath)) {
        const raw = fs.readFileSync(dimPropsPath, 'utf8');
        const rx = new RegExp(`(^\\s*dimension\\.)${escapeRx(oldFolder)}(\\s*=)`, 'gm');
        const next = raw.replace(rx, `$1${newFolder}$2`);
        if (next !== raw) {
            console.log(`  2. shaders/dimension.properties: dimension.${oldFolder} -> dimension.${newFolder}`);
            if (apply) fs.writeFileSync(dimPropsPath, next, 'utf8');
        } else {
            console.log(`  2. shaders/dimension.properties: no dimension.${oldFolder} entry found`);
        }
    }

    // 3. Update shaders/shaders.properties
    const propsPath = path.join(SHADERS, 'shaders.properties');
    if (fs.existsSync(propsPath)) {
        const raw = fs.readFileSync(propsPath, 'utf8');
        let next = raw
            .replace(new RegExp(`\\bprogram\\.${escapeRx(oldFolder)}/`, 'g'), `program.${newFolder}/`)
            .replace(new RegExp(`\\bDIM${escapeRx(oldDimTag)}\\b`, 'g'), `DIM${newDimTag}`)
            .replace(new RegExp(`\\bDIM${escapeRx(oldDimTag)}_`, 'g'), `DIM${newDimTag}_`)
            .replace(new RegExp(`\\b${escapeRx(oldPrefix)}_`, 'g'), `${newPrefix}_`);
        if (next !== raw) {
            console.log(`  3. shaders/shaders.properties: updated program.${oldFolder}/, DIM${oldDimTag}*, and ${oldPrefix}_*`);
            if (apply) fs.writeFileSync(propsPath, next, 'utf8');
        }
    }

    // 4. Update shaders/lang/en_US.lang
    const langPath = path.join(SHADERS, 'lang/en_US.lang');
    if (fs.existsSync(langPath)) {
        const raw = fs.readFileSync(langPath, 'utf8');
        const next = raw
            .replace(new RegExp(`\\bDIM${escapeRx(oldDimTag)}\\b`, 'g'), `DIM${newDimTag}`)
            .replace(new RegExp(`\\bDIM${escapeRx(oldDimTag)}_`, 'g'), `DIM${newDimTag}_`)
            .replace(new RegExp(`\\b${escapeRx(oldPrefix)}_`, 'g'), `${newPrefix}_`);
        if (next !== raw) {
            console.log(`  4. shaders/lang/en_US.lang: updated DIM${oldDimTag}* and ${oldPrefix}_*`);
            if (apply) fs.writeFileSync(langPath, next, 'utf8');
        }
    }

    scanLeftoverRefs(oldFolder, oldId, oldPrefix, oldDimTag);

    if (!apply) {
        console.log('\n[DRY RUN] No files were modified. Re-run with --apply to move the dimension.');
    } else {
        console.log('\nDone! Run "node tools/validate-pack.mjs" to verify the moved dimension.');
    }
    process.exit(0);
}

// ============================================================================
// MODE 1C: --delete-dimension <world> [--reassign-dim-ids <targetWorld>]
// ============================================================================
if (flags['delete-dimension']) {
    const targetFolder = String(flags['delete-dimension']);
    const reassignTo = flags['reassign-dim-ids'] ? String(flags['reassign-dim-ids']) : null;

    if (!/^world-?\d+$/.test(targetFolder)) {
        console.error('Error: Usage: node tools/sync-worlds.mjs --delete-dimension <worldN> [--reassign-dim-ids <targetWorld>] [--force] [--apply]');
        process.exit(1);
    }
    if ((targetFolder === 'world0' || targetFolder === 'world999') && !force) {
        console.error(`[GUARD] Refusing to delete protected dimension "${targetFolder}" (pass --force to override).`);
        process.exit(1);
    }

    const targetDir = path.join(SHADERS, targetFolder);
    if (!fs.existsSync(targetDir)) {
        console.error(`[GUARD] Dimension folder shaders/${targetFolder}/ does not exist.`);
        process.exit(1);
    }
    if (reassignTo) {
        if (reassignTo === targetFolder) {
            console.error(`[GUARD] --reassign-dim-ids target cannot be the same dimension (${targetFolder}).`);
            process.exit(1);
        }
        if (!fs.existsSync(path.join(SHADERS, reassignTo))) {
            console.error(`[GUARD] --reassign-dim-ids target shaders/${reassignTo}/ does not exist.`);
            process.exit(1);
        }
    }

    const state = scanExistingDimensions();
    const meta = state.byFolder.get(targetFolder) || {};
    const worldId = meta.id ?? targetFolder.match(/^world(-?\d+)$/)[1];
    const dimTag = meta.dimTag ?? worldId.replace('-', 'n');
    const worldPrefix = meta.prefix ?? `WORLD${dimTag}`;

    console.log(`Mode: ${apply ? 'APPLY' : 'DRY RUN'} | Deleting dimension ${targetFolder} (ID=${worldId}, prefix=${worldPrefix}, screen=DIM${dimTag})`);

    // 1. Delete folder
    console.log(`  1. Remove folder shaders/${targetFolder}/`);
    if (apply) fs.rmSync(targetDir, { recursive: true, force: true });

    // 2. Remove from shaders/dimension.properties (optionally reassigning dim IDs)
    const dimPropsPath = path.join(SHADERS, 'dimension.properties');
    if (fs.existsSync(dimPropsPath)) {
        const raw = fs.readFileSync(dimPropsPath, 'utf8');
        const eol = detectEol(raw);
        const lines = raw.split(/\r?\n/);
        const removedIds = [];
        const keep = [];

        for (let i = 0; i < lines.length; i++) {
            const dm = lines[i].match(new RegExp(`^\\s*dimension\\.${escapeRx(targetFolder)}\\s*=\\s*(.*)$`));
            if (!dm) {
                keep.push(lines[i]);
                continue;
            }
            // Also drop a single immediately preceding "# <Name>" header comment if present
            if (keep.length > 0 && /^#\s+[^#]/.test(keep[keep.length - 1])) {
                keep.pop();
            }
            let rhs = dm[1];
            let hasCont = /\\\s*$/.test(rhs);
            removedIds.push(...rhs.replace(/\\\s*$/, '').trim().split(/\s+/).filter(Boolean));
            while (hasCont && i + 1 < lines.length) {
                i++;
                rhs = lines[i];
                hasCont = /\\\s*$/.test(rhs);
                removedIds.push(...rhs.replace(/\\\s*$/, '').trim().split(/\s+/).filter(Boolean));
            }
        }

        let updated = keep.join(eol);
        if (reassignTo && removedIds.length > 0) {
            const targetRx = new RegExp(`(^\\s*dimension\\.${escapeRx(reassignTo)}\\s*=[^\\r\\n]*(?:\\\\\\r?\\n[^\\r\\n]*)*)`, 'm');
            if (targetRx.test(updated)) {
                updated = updated.replace(targetRx, `$1 \\${eol}        ${removedIds.join(' ')}`);
                console.log(`  2. shaders/dimension.properties: removed dimension.${targetFolder} and reassigned [${removedIds.join(', ')}] -> ${reassignTo}`);
            } else {
                console.log(`  2. shaders/dimension.properties: removed dimension.${targetFolder} (warning: dimension.${reassignTo} not found for reassignment)`);
            }
        } else {
            console.log(`  2. shaders/dimension.properties: removed dimension.${targetFolder}${removedIds.length ? ` (unmapped: ${removedIds.join(', ')})` : ''}`);
        }
        if (apply) fs.writeFileSync(dimPropsPath, updated, 'utf8');
    }

    // 3. Remove from shaders/shaders.properties
    const propsPath = path.join(SHADERS, 'shaders.properties');
    if (fs.existsSync(propsPath)) {
        const raw = fs.readFileSync(propsPath, 'utf8');
        const eol = detectEol(raw);
        let next = raw;
        let removedEnables = 0;

        // 3a. Remove program.<targetFolder>/composite*.enabled lines
        next = next.replace(new RegExp(`^[ \\t]*program\\.${escapeRx(targetFolder)}\\/[^\\r\\n]+\\r?\\n?`, 'gm'), () => {
            removedEnables++;
            return '';
        });

        // 3b. Remove screen.DIM<tag> .. WORLD<prefix>_STAR_CI block (plus preceding comment header)
        const screenBlockRx = new RegExp(
            `(?:^[ \\t]*#[^\\r\\n]*Settings Screen[^\\r\\n]*\\r?\\n)?^[ \\t]*screen\\.DIM${escapeRx(dimTag)}\\s*=[\\s\\S]*?${escapeRx(worldPrefix)}_STAR_CI[^\\r\\n]*(?:\\r?\\n){0,2}`,
            'm',
        );
        const screenRemoved = screenBlockRx.test(next);
        next = next.replace(screenBlockRx, '');

        // 3c. Remove [DIM<tag>] button from its parent screen (re-packs CONFIGURATION pinned footer or cleans dangling "\")
        let btnRemoved = false;
        const cfgRx = /([ \t]*screen\.CONFIGURATION\s*=[^\r\n]*(?:\\\r?\n[^\r\n]*)*)/m;
        const cfgMatch = next.match(cfgRx);
        if (cfgMatch && cfgMatch[1].includes(`[DIM${dimTag}]`)) {
            const pinned = formatPinnedConfigScreen(cfgMatch[1], eol, (main) => main.filter((t) => t !== `[DIM${dimTag}]`));
            if (pinned) {
                next = next.replace(cfgMatch[1], pinned.text);
                btnRemoved = true;
            }
        }
        if (!btnRemoved) {
            const btnLines = next.split(/\r?\n/);
            const tokenRx = new RegExp(`\\[DIM${escapeRx(dimTag)}\\]`, 'g');
            for (let i = 0; i < btnLines.length; i++) {
                if (!tokenRx.test(btnLines[i])) continue;
                btnRemoved = true;
                const hadCont = /\\\s*$/.test(btnLines[i]);
                const body = btnLines[i].replace(/\\\s*$/, '').replace(tokenRx, '').replace(/\s{2,}/g, ' ').trimEnd();
                if (!/^\s*screen\./.test(body) && body.trim() === '') {
                    btnLines[i] = null;
                    if (!hadCont) {
                        for (let p = i - 1; p >= 0; p--) {
                            if (btnLines[p] !== null) {
                                btnLines[p] = btnLines[p].replace(/\s*\\\s*$/, '');
                                break;
                            }
                        }
                    }
                } else {
                    btnLines[i] = hadCont ? `${body} \\` : body;
                }
            }
            next = btnLines.filter((l) => l !== null).join(eol);
        }

        // 3d. Remove <worldPrefix>_LIGHT_CR slider line
        const sliderRx = new RegExp(`^[ \\t]*${escapeRx(worldPrefix)}_LIGHT_CR[^\\r\\n]*\\r?\\n?`, 'm');
        const sliderRemoved = sliderRx.test(next);
        next = next.replace(sliderRx, '');

        console.log(`  3. shaders/shaders.properties: -${removedEnables} composite enable(s), screens=${screenRemoved}, button=${btnRemoved}, sliders=${sliderRemoved}`);
        if (apply) fs.writeFileSync(propsPath, next, 'utf8');
    }

    // 4. Remove from shaders/lang/en_US.lang
    const langPath = path.join(SHADERS, 'lang/en_US.lang');
    if (fs.existsSync(langPath)) {
        const raw = fs.readFileSync(langPath, 'utf8');
        const blockRx = new RegExp(
            `^[ \\t]*screen\\.DIM${escapeRx(dimTag)}\\s*=[\\s\\S]*?option\\.${escapeRx(worldPrefix)}_STAR_TI\\.comment\\s*=[^\\r\\n]*(?:\\r?\\n){0,2}`,
            'm',
        );
        const removed = blockRx.test(raw);
        if (removed) {
            const next = raw.replace(blockRx, '');
            console.log(`  4. shaders/lang/en_US.lang: removed DIM${dimTag} screens & ${worldPrefix}_* keys`);
            if (apply) fs.writeFileSync(langPath, next, 'utf8');
        }
    }

    scanLeftoverRefs(targetFolder, worldId, worldPrefix, dimTag);

    if (!apply) {
        console.log('\n[DRY RUN] No files were modified. Re-run with --apply to delete the dimension.');
    } else {
        console.log('\nDone! Run "node tools/validate-pack.mjs" to verify the remaining dimensions.');
    }
    process.exit(0);
}

// ============================================================================
// MODE 2: --promote / --mirror (New program in a dimension -> main/ + all other worlds)
// ============================================================================
if (flags.promote !== undefined || flags.mirror !== undefined) {
    const targetProgram = typeof flags.promote === 'string'
        ? flags.promote
        : (typeof flags.mirror === 'string' ? flags.mirror : null);
    const renderTargets = String(flags.rendertargets || '0');

    // Discover which programs exist in which world folders
    const progWorlds = new Map(); // stem -> Map<worldName, string[] exts>
    for (const w of cfg.worldDirs) {
        for (const f of getWrappers(w)) {
            const ext = path.extname(f).slice(1).toLowerCase();
            const stem = path.basename(f, path.extname(f));
            if (targetProgram && stem !== targetProgram) continue;
            if (!progWorlds.has(stem)) progWorlds.set(stem, new Map());
            const wm = progWorlds.get(stem);
            if (!wm.has(w)) wm.set(w, []);
            wm.get(w).push(ext);
        }
    }

    // Filter to either the explicit program OR any program not yet mirrored to all worlds (or standalone not in main/)
    const candidates = [];
    for (const [stem, wm] of progWorlds) {
        const missingWorlds = cfg.worldDirs.filter((w) => !wm.has(w));
        const sourceWorld = flags.from && wm.has(String(flags.from))
            ? String(flags.from)
            : (wm.has(cfg.referenceWorld) ? cfg.referenceWorld : [...wm.keys()][0]);
        const exts = wm.get(sourceWorld);
        const mainInc = getMainIncludePath(cfg, stem);
        const mainFile = path.join(SHADERS, mainInc.slice(1));
        const hasStandalone = cfg.layout === 'wrapper-main' && exts.some((ext) => {
            const src = fs.readFileSync(path.join(SHADERS, sourceWorld, `${stem}.${ext}`), 'utf8');
            return !src.includes(mainInc);
        });

        if (targetProgram || missingWorlds.length > 0 || hasStandalone) {
            candidates.push({ stem, sourceWorld, exts, missingWorlds, mainInc, mainFile, hasStandalone });
        }
    }

    if (candidates.length === 0) {
        console.log(targetProgram
            ? `Program "${targetProgram}" not found in any dimension folder (${cfg.worldDirs.join(', ')}).`
            : `All programs across ${cfg.worldDirs.length} dimension folders are already mirrored and linked to ${cfg.mainDirName}/.`);
        process.exit(0);
    }

    console.log(`Mode: ${apply ? 'APPLY' : 'DRY RUN'} | Promoting/mirroring ${candidates.length} program(s) across ${cfg.worldDirs.length} dimension folders`);

    function stripWrapperBoilerplate(src) {
        return src
            .replace(/^\s*\/\/\s*(?:Vertex|Fragment|Geometry|Compute)\s+GL\s+version\s*\r?\n/im, '')
            .replace(/^\s*#version\s+[^\r\n]+\r?\n?/m, '')
            .replace(/^\s*#define\s+(?:VERTEX|FRAGMENT|GEOMETRY|COMPUTE|COMPOSITE|DEFERRED|GBUFFERS|SHADOW)\b[^\r\n]*\r?\n?/gm, '')
            .replace(/^\s*#include\s+"(?:\/lib\/settings\.glsl|\/lib\/utility\/common\.glsl|world\.glsl|\/lib\/dimension\/worldResolver\.glsl)"\s*\r?\n?/gm, '')
            .trim();
    }

    function indentBody(body) {
        return body.split(/\r?\n/).map((l) => (l.length ? `    ${l}` : '')).join('\n');
    }

    for (const c of candidates) {
        console.log(`\n=== Program: ${c.stem} (source: ${c.sourceWorld}, stages: ${c.exts.join(', ')}) ===`);

        // Step A: Promote raw shader(s) into shaders/main/... if wrapper-main layout & standalone
        if (cfg.layout === 'wrapper-main') {
            if (c.hasStandalone) {
                const sections = [`/// Program: ${c.stem}`, ''];
                const macroMap = { vsh: 'VERTEX', fsh: 'FRAGMENT', gsh: 'GEOMETRY', tcs: 'TESS_CONTROL', tes: 'TESS_EVAL', csh: 'COMPUTE' };
                const titleMap = { vsh: 'Vertex Shader', fsh: 'Fragment Shader', gsh: 'Geometry Shader', csh: 'Compute Shader' };
                for (const ext of c.exts) {
                    const raw = fs.readFileSync(path.join(SHADERS, c.sourceWorld, `${c.stem}.${ext}`), 'utf8');
                    const body = stripWrapperBoilerplate(raw);
                    sections.push(
                        `/// -------------------------------- /// ${titleMap[ext] || ext.toUpperCase()} /// -------------------------------- ///`,
                        '',
                        `#ifdef ${macroMap[ext] || ext.toUpperCase()}`,
                        indentBody(body),
                        '#endif',
                        '',
                    );
                }
                const mergedMain = sections.join('\n').replace(/\n+$/, '') + (cfg.trailingNewline ? '\n' : '');
                console.log(`  [MAIN]    ${apply ? 'Extracted' : 'Would extract'} standalone code -> ${path.relative(cfg.rootDir, c.mainFile).replace(/\\/g, '/')}`);
                if (apply) {
                    fs.mkdirSync(path.dirname(c.mainFile), { recursive: true });
                    fs.writeFileSync(c.mainFile, mergedMain, 'utf8');
                }
                // Replace source world's raw files with clean thin wrappers
                for (const ext of c.exts) {
                    console.log(`  [WRAP]    ${apply ? 'Wrapped' : 'Would wrap'} ${c.sourceWorld}/${c.stem}.${ext} -> #include "${c.mainInc}"`);
                    if (apply) {
                        fs.writeFileSync(
                            path.join(SHADERS, c.sourceWorld, `${c.stem}.${ext}`),
                            renderWrapperSource(cfg, c.stem, ext),
                            'utf8',
                        );
                    }
                }
            } else if (!fs.existsSync(c.mainFile)) {
                console.log(`  [MAIN]    ${apply ? 'Scaffolded missing' : 'Would scaffold missing'} ${path.relative(cfg.rootDir, c.mainFile).replace(/\\/g, '/')}`);
                if (apply) {
                    fs.mkdirSync(path.dirname(c.mainFile), { recursive: true });
                    fs.writeFileSync(c.mainFile, renderMainSource(cfg, c.stem, c.exts, renderTargets), 'utf8');
                }
            } else {
                console.log(`  [MAIN]    Already linked to ${c.mainInc}`);
            }
        }

        // Step B: Mirror wrappers from sourceWorld to every other dimension folder
        for (const w of cfg.worldDirs) {
            if (w === c.sourceWorld) continue;
            for (const ext of c.exts) {
                const srcFile = path.join(SHADERS, c.sourceWorld, `${c.stem}.${ext}`);
                const dstFile = path.join(SHADERS, w, `${c.stem}.${ext}`);
                const content = c.hasStandalone
                    ? renderWrapperSource(cfg, c.stem, ext)
                    : fs.readFileSync(srcFile, 'utf8');
                const needsWrite = !fs.existsSync(dstFile) ||
                    fs.readFileSync(dstFile, 'utf8').replace(/\r\n/g, '\n') !== content.replace(/\r\n/g, '\n');
                if (needsWrite) {
                    console.log(`  [MIRROR]  ${apply ? 'Wrote' : 'Would write'} ${w}/${c.stem}.${ext}`);
                    if (apply) fs.writeFileSync(dstFile, content, 'utf8');
                }
            }
        }
    }

    if (!apply) {
        console.log('\n[DRY RUN] No files were modified. Re-run with --apply to promote & mirror.');
    }
    process.exit(0);
}

// ============================================================================
// MODE 3 (Default): Check / sync all wrappers from reference world to other worlds
// ============================================================================
const refDir = path.join(SHADERS, refWorld);
const refWrappers = getWrappers(refWorld);
const otherWorlds = cfg.worldDirs.filter((w) => w !== refWorld);

let driftCount = 0;
let updatedCount = 0;

for (const w of otherWorlds) {
    const wDir = path.join(SHADERS, w);
    const wFiles = new Set(getWrappers(w));

    for (const f of refWrappers) {
        const srcPath = path.join(refDir, f);
        const dstPath = path.join(wDir, f);
        const srcNorm = fs.readFileSync(srcPath, 'utf8').replace(/\r\n/g, '\n');

        if (!wFiles.has(f)) {
            driftCount++;
            if (apply) {
                fs.copyFileSync(srcPath, dstPath);
                updatedCount++;
                console.log(`[ADDED]   ${w}/${f}`);
            } else {
                console.log(`[MISSING] ${w}/${f}`);
            }
        } else {
            const dstNorm = fs.readFileSync(dstPath, 'utf8').replace(/\r\n/g, '\n');
            if (srcNorm !== dstNorm) {
                const eofOnly = srcNorm.trimEnd() === dstNorm.trimEnd();
                driftCount++;
                if (apply) {
                    fs.copyFileSync(srcPath, dstPath);
                    updatedCount++;
                    console.log(`[SYNCED]  ${w}/${f}`);
                } else {
                    console.log(`[DRIFT]   ${w}/${f} differs from ${refWorld}/${f}${eofOnly ? ' (trailing newline only)' : ''}`);
                }
            }
        }
    }

    for (const f of wFiles) {
        if (!refWrappers.includes(f)) {
            console.log(`[EXTRA]   ${w}/${f} (not in ${refWorld}/; run --mirror to promote & sync across all worlds)`);
        }
    }
}

if (driftCount === 0) {
    console.log(`All ${otherWorlds.length} dimension folders match ${refWorld}/ (${refWrappers.length} wrappers each).`);
} else if (!apply) {
    console.log(`\nFound ${driftCount} wrapper difference(s). Run with --apply to sync from ${refWorld}/ (world.glsl is never touched).`);
    process.exit(1);
} else {
    console.log(`\nSynced ${updatedCount} wrapper file(s) from ${refWorld}/.`);
}
