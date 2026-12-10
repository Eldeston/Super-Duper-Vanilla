#!/usr/bin/env node
/**
 * Super Duper Vanilla (and any multi-world Iris shaderpack) —
 * Dynamic Per-Dimension Option Auditor & Scaffolder.
 *
 * Dynamically discovers every shaders/world-X/world.glsl folder on disk (no hardcoded world list!).
 *
 * Usage:
 *   node tools/sync-dim-options.mjs --audit
 *   node tools/sync-dim-options.mjs --scaffold-option MY_FLAG --default 0 --range "0 1" --label "My flag" --comment "Enables my feature in {dim}."
 */

import fs from 'node:fs';
import path from 'node:path';
import { parseArgs, loadPackConfig } from './lib/pack-config.mjs';

const { flags } = parseArgs(process.argv.slice(2));
const cfg = loadPackConfig(process.cwd(), flags);
const SHADERS = cfg.shadersDir;

const langText = fs.existsSync(path.join(SHADERS, 'lang/en_US.lang'))
    ? fs.readFileSync(path.join(SHADERS, 'lang/en_US.lang'), 'utf8')
    : '';

// Dynamically discover all dimension folders, their prefixes, and their friendly "in <dim>" phrases
const dimMeta = [];
for (const folder of cfg.worldDirs) {
    const wgPath = path.join(SHADERS, folder, 'world.glsl');
    if (!fs.existsSync(wgPath)) continue;
    const wgText = fs.readFileSync(wgPath, 'utf8');
    const prefMatch = wgText.match(/^#define\s+WORLD_PREFIX\s+([A-Za-z0-9_]+)/m);
    const idMatch = wgText.match(/^#define\s+WORLD_ID\s+(-?\d+)/m);
    if (!prefMatch) continue;
    const prefix = prefMatch[1];
    const id = idMatch ? idMatch[1] : folder.replace('world', '');
    // Infer the "in <dim>" phrase from existing en_US.lang (e.g. option.WORLD0_CLOUDS.comment = Clouds in the Overworld.)
    const phraseMatch = langText.match(new RegExp(`^\\s*option\\.${prefix}_CLOUDS\\.comment\\s*=\\s*Clouds in (.+?)\\.\\s*$`, 'm'));
    const dimName = phraseMatch ? phraseMatch[1] : `dimension ${id}`;
    dimMeta.push({ folder, id, prefix, dimName });
}

if (flags['scaffold-option']) {
    const suffix = String(flags['scaffold-option']).toUpperCase().replace(/^WORLD_?/, '');
    const defVal = String(flags.default ?? '0');
    const range = String(flags.range ?? '0 1');
    const label = String(flags.label ?? suffix);
    const comment = String(flags.comment ?? `${label} in {dim}.`);
    const isBoolFlag = range.trim() === '0 1';

    console.log(`=== 1. shaders/lib/dimension/worldResolver.glsl ===`);
    console.log(`#define WORLD_${suffix} W_SYM(_${suffix})\n`);

    console.log(`=== 2. shaders/world*/world.glsl (${dimMeta.length} discovered dimensions) ===`);
    for (const d of dimMeta) {
        console.log(`[${d.folder}/world.glsl] #define ${d.prefix}_${suffix} ${defVal} // ${label} [${range}]`);
    }

    console.log(`\n=== 3. shaders/shaders.properties (add to each DIM* screen + sliders if numeric) ===`);
    console.log(dimMeta.map((d) => `${d.prefix}_${suffix}`).join(' '));

    console.log(`\n=== 4. shaders/lang/en_US.lang ===`);
    for (const d of dimMeta) {
        const c = comment.replace(/\{dim\}/g, d.dimName);
        console.log(`option.${d.prefix}_${suffix} = ${label}`);
        console.log(`option.${d.prefix}_${suffix}.comment = ${c}`);
        if (isBoolFlag) {
            console.log(`value.${d.prefix}_${suffix}.0 = Off`);
            console.log(`value.${d.prefix}_${suffix}.1 = On`);
        }
        console.log('');
    }
    process.exit(0);
}

// Default: --audit
const resolverPath = path.join(SHADERS, 'lib/dimension/worldResolver.glsl');
const resolverText = fs.readFileSync(resolverPath, 'utf8');
const suffixes = [...resolverText.matchAll(/^#define\s+WORLD_([A-Z0-9_]+)\s+W_SYM\(_([A-Z0-9_]+)\)/gm)].map((m) => m[2]);
const propsText = fs.readFileSync(path.join(SHADERS, 'shaders.properties'), 'utf8');

let issues = 0;
for (const d of dimMeta) {
    const wgText = fs.readFileSync(path.join(SHADERS, d.folder, 'world.glsl'), 'utf8');
    let missingGlsl = 0;
    let missingProps = 0;
    let missingLang = 0;

    for (const s of suffixes) {
        const full = `${d.prefix}_${s}`;
        if (!new RegExp(`^#define\\s+${full}\\b`, 'm').test(wgText)) {
            console.error(`  [MISSING world.glsl] ${d.folder}: ${full}`);
            missingGlsl++;
            issues++;
        }
        if (!new RegExp(`\\b${full}\\b`).test(propsText)) {
            console.error(`  [MISSING shaders.properties] ${full}`);
            missingProps++;
            issues++;
        }
        if (!new RegExp(`^\\s*option\\.${full}\\s*=`, 'm').test(langText)) {
            console.error(`  [MISSING en_US.lang] option.${full}`);
            missingLang++;
            issues++;
        }
    }
    console.log(`${d.folder.padEnd(9)} (${d.prefix.padEnd(8)}): ${suffixes.length} options | missing glsl=${missingGlsl}, props=${missingProps}, lang=${missingLang}`);
}

console.log(`\nTotal: ${dimMeta.length} dimensions x ${suffixes.length} options = ${dimMeta.length * suffixes.length} options | ${issues} issue(s).`);
process.exit(issues > 0 ? 1 : 0);
