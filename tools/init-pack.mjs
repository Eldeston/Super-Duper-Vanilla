#!/usr/bin/env node
/**
 * Pack-Agnostic Iris Shaderpack Setup & Config Generator (tools/init-pack.mjs)
 *
 * Drop tools/ into any fresh or existing Iris shaderpack and run:
 *   node tools/init-pack.mjs              # Auto-detect pack layout & preview tools/pack.config.json
 *   node tools/init-pack.mjs --apply      # Write tools/pack.config.json
 *   node tools/init-pack.mjs --scaffold --name "My Shader" --layout flat --glsl "330 compatibility" --apply
 *
 * Safe dry-run by default! Refuses to overwrite existing files unless --overwrite is passed.
 */

import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from './lib/pack-config.mjs';

const { flags } = parseArgs(process.argv.slice(2));

if (flags.help || flags.h) {
    console.log(`Usage:
  node tools/init-pack.mjs [options]

Options:
  --apply                 Write tools/pack.config.json (and starter shaders/ if --scaffold)
  --overwrite             Overwrite an existing tools/pack.config.json
  --scaffold              Also create a minimal starter shaders/ directory (for a brand-new pack)
  --name "<Pack Name>"    Shaderpack display name (default: auto-detected or folder name)
  --layout <mode>         wrapper-main | flat (default: auto-detected, or flat with --scaffold)
  --glsl "<ver>"          Base GLSL version (default: auto-detected, or "330 compatibility")
  --shaders-dir <dir>     Shaders directory name (default: shaders)
  --mods <list>           Include mod presets (comma-separated: voxy,dh,clrwl,physics,all)`);
    process.exit(0);
}

const ROOT = process.cwd();
const apply = Boolean(flags.apply);
const overwrite = Boolean(flags.overwrite);
const scaffold = Boolean(flags.scaffold);
const shadersDirName = String(flags['shaders-dir'] || 'shaders');
const shadersDir = path.resolve(ROOT, shadersDirName);
const configPath = path.join(ROOT, 'tools', 'pack.config.json');

if (fs.existsSync(configPath) && !overwrite) {
    console.error(`[GUARD] tools/pack.config.json already exists (pass --overwrite to regenerate it).`);
    process.exit(1);
}

function walkFiles(dir) {
    const out = [];
    if (!fs.existsSync(dir)) return out;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) out.push(...walkFiles(full));
        else out.push(full);
    }
    return out;
}

const hasShadersDir = fs.existsSync(shadersDir);
const worldDirs = hasShadersDir
    ? fs.readdirSync(shadersDir, { withFileTypes: true })
        .filter((d) => d.isDirectory() && /^world-?\d+$/.test(d.name))
        .map((d) => d.name)
        .sort()
    : [];
const hasMainDir = hasShadersDir && fs.existsSync(path.join(shadersDir, 'main'));
const layout = String(flags.layout || (hasMainDir ? 'wrapper-main' : 'flat'));
if (layout !== 'wrapper-main' && layout !== 'flat') {
    console.error('Error: --layout must be "wrapper-main" or "flat".');
    process.exit(1);
}

const referenceWorld = worldDirs.includes('world0')
    ? 'world0'
    : (worldDirs[0] || (layout === 'wrapper-main' ? 'world0' : null));

// Auto-detect GLSL version, trailing newline, includeHeader, mainSubdirs, and active mods
let glslVersion = flags.glsl ? String(flags.glsl) : null;
let trailingNewline = false;
let includeHeader = [];
const mainSubdirs = {};
const detectedMods = new Set();

if (scaffold && layout === 'wrapper-main' && !hasShadersDir) {
    includeHeader = [
        '#include "/lib/settings.glsl"',
        '#include "/lib/utility/common.glsl"',
        '#include "world.glsl"',
        '#include "/lib/dimension/worldResolver.glsl"',
    ];
    mainSubdirs.gbuffers_ = 'gbuffers';
    mainSubdirs.shadow = 'shadow';
}

if (hasShadersDir) {
    const allFiles = walkFiles(shadersDir);
    for (const f of allFiles) {
        const base = path.basename(f);
        if (base.startsWith('voxy_')) detectedMods.add('voxy');
        if (base.startsWith('dh_')) detectedMods.add('dh');
        if (base.startsWith('clrwl_')) detectedMods.add('clrwl');
        if (base.startsWith('physics_')) detectedMods.add('physics');
    }

    const sampleDir = referenceWorld && fs.existsSync(path.join(shadersDir, referenceWorld))
        ? path.join(shadersDir, referenceWorld)
        : shadersDir;
    if (fs.existsSync(sampleDir)) {
        const sampleFiles = fs.readdirSync(sampleDir).filter((f) => /\.(vsh|fsh|csh)$/i.test(f) && !f.startsWith('gbuffers_line'));
        let withNl = 0;
        for (const f of sampleFiles.slice(0, 12)) {
            const raw = fs.readFileSync(path.join(sampleDir, f), 'utf8');
            if (/[\r\n]$/.test(raw)) withNl++;
            if (!glslVersion) {
                const vm = raw.match(/^\s*#version\s+([^\r\n]+)/m);
                if (vm) glslVersion = vm[1].trim();
            }
            if (layout === 'wrapper-main' && includeHeader.length === 0) {
                const incs = [...raw.matchAll(/^\s*#include\s+"([^"]+)"/gm)].map((m) => m[0].trim());
                if (incs.length > 1) includeHeader = incs.slice(0, -1);
            }
        }
        trailingNewline = sampleFiles.length > 0 && withNl > sampleFiles.slice(0, 12).length / 2;
    }

    if (hasMainDir) {
        const mainDir = path.join(shadersDir, 'main');
        for (const e of fs.readdirSync(mainDir, { withFileTypes: true })) {
            if (!e.isDirectory()) continue;
            if (e.name === 'gbuffers') mainSubdirs.gbuffers_ = 'gbuffers';
            else if (e.name === 'shadow') mainSubdirs.shadow = 'shadow';
            else if (e.name === 'modded') {
                for (const m of ['dh_', 'voxy_', 'clrwl_', 'physics_']) mainSubdirs[m] = 'modded';
            }
        }
    }
}

if (!glslVersion) glslVersion = '330 compatibility';

if (flags.mods) {
    const req = String(flags.mods).toLowerCase().split(',').map((s) => s.trim()).filter(Boolean);
    if (req.includes('all')) ['voxy', 'dh', 'clrwl', 'physics'].forEach((m) => detectedMods.add(m));
    else req.forEach((m) => detectedMods.add(m));
}

// Build pack.config.json presets
const programPresets = [];
const stageOverrides = {
    gbuffers_line: {
        glslVersion: `${Math.max(330, Number((glslVersion.match(/^(\d+)/) || [0, 330])[1]))} core`,
        reason: 'Iris/Minecraft line shader requires core profile',
    },
};

if (detectedMods.has('voxy')) {
    programPresets.push({
        name: 'voxy',
        match: '^voxy_',
        mainSubdir: mainSubdirs.voxy_ || 'modded',
        stages: ['glsl'],
        omitVersion: true,
        omitVersionReason: 'Voxy injects its own #version header',
        template: 'custom_entry',
        entryPoint: 'void voxy_emitFragment(VoxyFragmentParameters parameters)',
        rendertargets: '0,1,2,3',
        defines: ['VOXY_GBUFFERS'],
        reminder: 'Register this shader in voxy.json if Voxy should bind it.',
    });
}
if (detectedMods.has('clrwl')) {
    stageOverrides.clrwl_shadow_distort = {
        glslVersion: '430 compatibility',
        stages: ['csh'],
        rootLevel: true,
        reason: 'Root-level Colorwheel compute shader requires GLSL 430+',
    };
    programPresets.push(
        { name: 'clrwl_shadow_distort', match: '^clrwl_shadow_distort$', kind: 'compute', stages: ['csh'], rootLevel: true, template: 'compute' },
        { name: 'clrwl_shadow', match: '^clrwl_.*shadow', kind: 'shadow', mainSubdir: mainSubdirs.clrwl_ || 'modded', stages: ['vsh', 'fsh'], template: 'clrwl_shadow', rendertargets: '0', defines: ['CLRWL_SHADOW'] },
        { name: 'clrwl_gbuffer', match: '^clrwl_', kind: 'gbuffer', mainSubdir: mainSubdirs.clrwl_ || 'modded', stages: ['vsh', 'fsh'], template: 'clrwl_gbuffer', rendertargets: '0,1,2,3', defines: ['CLRWL_GBUFFERS'] },
    );
}
if (detectedMods.has('dh')) {
    programPresets.push(
        { name: 'dh_shadow', match: '^dh_.*shadow', kind: 'shadow', mainSubdir: mainSubdirs.dh_ || 'modded', stages: ['vsh', 'fsh'], template: 'shadow', rendertargets: '0', defines: ['DH_SHADOW'] },
        { name: 'dh_gbuffer', match: '^dh_', kind: 'gbuffer', mainSubdir: mainSubdirs.dh_ || 'modded', stages: ['vsh', 'fsh'], template: 'gbuffer', rendertargets: '0,1,2,3', defines: ['DH_GBUFFERS'] },
    );
}
if (detectedMods.has('physics')) {
    programPresets.push({
        name: 'physics',
        match: '^physics_',
        kind: 'gbuffer',
        mainSubdir: mainSubdirs.physics_ || 'modded',
        stages: ['vsh', 'fsh'],
        template: 'gbuffer',
        rendertargets: '0,1,2,3',
        defines: ['PHYSICS_GBUFFERS'],
        stripPrefixForSubMacro: 'physics_',
    });
}

programPresets.push(
    { name: 'gbuffers', match: '^gbuffers_', kind: 'gbuffer', mainSubdir: mainSubdirs.gbuffers_ || '', stages: ['vsh', 'fsh'], template: 'gbuffer', rendertargets: '0,1,2,3', defines: ['GBUFFERS'], stripPrefixForSubMacro: 'gbuffers_' },
    { name: 'shadow', match: '^shadow(_|$)', kind: 'shadow', mainSubdir: mainSubdirs.shadow || '', stages: ['vsh', 'fsh'], template: 'shadow', rendertargets: '0', defines: ['SHADOW'], stripPrefixForSubMacro: 'shadow_' },
    { name: 'deferred_post', match: '^(composite|deferred|prepare|begin|setup|shadowcomp|final)', kind: 'deferred', stages: ['vsh', 'fsh'], template: 'fullscreen', rendertargets: '0' },
);

const packName = String(flags.name || path.basename(ROOT));
const generatedConfig = {
    name: packName,
    shadersDir: shadersDirName,
    layout,
    mainDir: 'main',
    referenceWorld,
    glslVersion,
    trailingNewline,
    extraWrapperExts: [],
    includeHeader,
    mainSubdirs,
    stageOverrides,
    programPresets,
};

console.log(`Mode: ${apply ? 'APPLY' : 'DRY RUN'} | Pack Setup: "${packName}"`);
console.log(`  shadersDir     : ${shadersDirName} (${hasShadersDir ? 'detected' : scaffold ? 'will scaffold' : 'not found yet'})`);
console.log(`  layout         : ${layout}`);
console.log(`  referenceWorld : ${referenceWorld || '(none — single root shaders/)'}`);
console.log(`  glslVersion    : ${glslVersion}`);
console.log(`  trailingNewline: ${trailingNewline}`);
console.log(`  detectedMods   : ${detectedMods.size ? [...detectedMods].join(', ') : '(none — vanilla Iris presets)'}`);
console.log(`  presets        : ${programPresets.map((p) => p.name).join(', ')}`);
console.log(`  target config  : tools/pack.config.json`);

const scaffoldFiles = [];
if (scaffold) {
    if (hasShadersDir && !overwrite) {
        console.error(`[GUARD] ${shadersDirName}/ already exists (refusing to --scaffold over an existing shaderpack without --overwrite).`);
        process.exit(1);
    }
    const nl = trailingNewline ? '\n' : '';
    if (layout === 'wrapper-main') {
        const makeWorldGlsl = (id, prefix) => [
            '/* -------- World identifiers -------- */',
            '',
            `#define WORLD_ID ${id}`,
            `#define WORLD_PREFIX ${prefix}`,
            '',
            '/* -------- World flags -------- */',
            '',
            `#define ${prefix}_SKYBOX 1 // Enable skybox [0 1]`,
            `#define ${prefix}_SKYLIGHT_I 1.00 // Custom skylight amount [0.00 0.25 0.50 0.75 1.00]`,
        ].join('\n') + nl;

        const makeWrapper = (stageMacro, extraDefs = []) => [
            `#version ${glslVersion}`,
            '',
            `#define ${stageMacro}`,
            ...extraDefs.map((d) => `#define ${d}`),
            '',
            ...includeHeader,
            '#include "/main/final.glsl"',
        ].join('\n') + nl;

        scaffoldFiles.push(
            {
                rel: `${shadersDirName}/dimension.properties`,
                content: [
                    'dimension.world0 = minecraft:overworld',
                    'dimension.world999 = *',
                ].join('\n') + nl,
            },
            {
                rel: `${shadersDirName}/block.properties`,
                content: [
                    '# Block IDs (keep disjoint from entity.properties; max 32767)',
                    'block.10000 = minecraft:short_grass',
                ].join('\n') + nl,
            },
            {
                rel: `${shadersDirName}/entity.properties`,
                content: [
                    '# Entity IDs (keep disjoint from block.properties; e.g. 20000+)',
                    'entity.20001 = minecraft:oak_boat',
                ].join('\n') + nl,
            },
            {
                rel: `${shadersDirName}/shaders.properties`,
                content: [
                    '## Profiles',
                    'profile.LOW = ',
                    'profile.MEDIUM = ',
                    'profile.HIGH = ',
                    '',
                    '## Main shader settings screen',
                    'screen = \\',
                    '    <profile> [CONFIGURATION] \\',
                    '    <empty> [DEBUG]',
                    '',
                    'screen.DEBUG = \\',
                    '    <empty> <empty>',
                    '',
                    'screen.CONFIGURATION = \\',
                    '    [DIM0] <empty> \\',
                    '    <empty> [DIM999]',
                    '',
                    'screen.DIM0 = \\',
                    '    [DIM0_FLAGS] <empty>',
                    'screen.DIM0_FLAGS = \\',
                    '    WORLD0_SKYBOX WORLD0_SKYLIGHT_I',
                    '',
                    'screen.DIM999 = \\',
                    '    [DIM999_FLAGS] <empty>',
                    'screen.DIM999_FLAGS = \\',
                    '    WORLD999_SKYBOX WORLD999_SKYLIGHT_I',
                    '',
                    '## Sliders',
                    'sliders = \\',
                    '    WORLD0_SKYLIGHT_I \\',
                    '    WORLD999_SKYLIGHT_I',
                ].join('\n') + nl,
            },
            {
                rel: `${shadersDirName}/lang/en_US.lang`,
                content: [
                    '## Language format v1.0.0',
                    'profile.comment = Quality presets.',
                    'profile.LOW = Low',
                    'profile.MEDIUM = Medium (Default)',
                    'profile.HIGH = High',
                    '',
                    `screen.DEBUG = ${packName} v0.1.0`,
                    'screen.DEBUG.comment = Pack version and debug utilities.',
                    '',
                    'screen.CONFIGURATION = Configuration',
                    'screen.CONFIGURATION.comment = Per-dimension shader configuration.',
                    '    screen.DIM0 = Overworld settings',
                    '    screen.DIM0.comment = Sky and lighting settings for the Overworld.',
                    '        screen.DIM0_FLAGS = Features',
                    '        screen.DIM0_FLAGS.comment = Dimension feature toggles for the Overworld.',
                    '            option.WORLD0_SKYBOX = Skybox',
                    '            option.WORLD0_SKYBOX.comment = Enable custom skybox rendering in the Overworld.',
                    '            value.WORLD0_SKYBOX.0 = Off',
                    '            value.WORLD0_SKYBOX.1 = On',
                    '            option.WORLD0_SKYLIGHT_I = Skylight amount',
                    '            option.WORLD0_SKYLIGHT_I.comment = Base skylight strength in the Overworld.',
                    '',
                    '    screen.DIM999 = Wildcard dimension settings',
                    '    screen.DIM999.comment = Fallback sky and lighting settings for unrecognized modded dimensions.',
                    '        screen.DIM999_FLAGS = Features',
                    '        screen.DIM999_FLAGS.comment = Dimension feature toggles for unrecognized modded dimensions.',
                    '            option.WORLD999_SKYBOX = Skybox',
                    '            option.WORLD999_SKYBOX.comment = Enable custom skybox rendering in unrecognized modded dimensions.',
                    '            value.WORLD999_SKYBOX.0 = Off',
                    '            value.WORLD999_SKYBOX.1 = On',
                    '            option.WORLD999_SKYLIGHT_I = Skylight amount',
                    '            option.WORLD999_SKYLIGHT_I.comment = Base skylight strength in unrecognized modded dimensions.',
                ].join('\n') + nl,
            },
            {
                rel: `${shadersDirName}/lib/settings.glsl`,
                content: [
                    '/// -------------------------------- /// Global Settings /// -------------------------------- ///',
                    '',
                    '// Add global shader options here with // Description [v1 v2 ...]',
                ].join('\n') + nl,
            },
            {
                rel: `${shadersDirName}/lib/utility/common.glsl`,
                content: [
                    '#define MACRO_CONCAT_INNER(a, b) a##b',
                    '#define MACRO_CONCAT(a, b) MACRO_CONCAT_INNER(a, b)',
                    '',
                    'float squared(float x){ return x * x; }',
                    'float cubed(float x){ return x * x * x; }',
                ].join('\n') + nl,
            },
            {
                rel: `${shadersDirName}/lib/dimension/worldResolver.glsl`,
                content: [
                    '#define W_SYM(suffix) MACRO_CONCAT(WORLD_PREFIX, suffix)',
                    '',
                    '#define WORLD_SKYBOX W_SYM(_SKYBOX)',
                    '#define WORLD_SKYLIGHT_I W_SYM(_SKYLIGHT_I)',
                ].join('\n') + nl,
            },
            {
                rel: `${shadersDirName}/main/final.glsl`,
                content: [
                    '#ifdef VERTEX',
                    '    noperspective out vec2 texCoord;',
                    '',
                    '    void main(){',
                    '        texCoord = gl_MultiTexCoord0.xy;',
                    '        gl_Position = vec4(gl_Vertex.xy * 2.0 - 1.0, 0.0, 1.0);',
                    '    }',
                    '#endif',
                    '',
                    '#ifdef FRAGMENT',
                    '    const int colortex0Format = R11F_G11F_B10F;',
                    '    const int colortex1Format = RGB16_SNORM;',
                    '    const bool colortex0Clear = true;',
                    '    const bool colortex1Clear = true;',
                    '',
                    '    /* RENDERTARGETS: 0 */',
                    '    layout(location = 0) out vec4 colOut0;',
                    '',
                    '    noperspective in vec2 texCoord;',
                    '    uniform sampler2D colortex0;',
                    '',
                    '    void main(){',
                    '        colOut0 = vec4(texelFetch(colortex0, ivec2(gl_FragCoord.xy), 0).rgb, 1.0);',
                    '    }',
                    '#endif',
                ].join('\n') + nl,
            },
            { rel: `${shadersDirName}/world0/world.glsl`, content: makeWorldGlsl(0, 'WORLD0') },
            { rel: `${shadersDirName}/world0/final.vsh`, content: makeWrapper('VERTEX', ['FINAL']) },
            { rel: `${shadersDirName}/world0/final.fsh`, content: makeWrapper('FRAGMENT', ['FINAL']) },
            { rel: `${shadersDirName}/world999/world.glsl`, content: makeWorldGlsl(999, 'WORLD999') },
            { rel: `${shadersDirName}/world999/final.vsh`, content: makeWrapper('VERTEX', ['FINAL']) },
            { rel: `${shadersDirName}/world999/final.fsh`, content: makeWrapper('FRAGMENT', ['FINAL']) },
        );
    } else {
        scaffoldFiles.push(
            {
                rel: `${shadersDirName}/shaders.properties`,
                content: [
                    '## Profiles',
                    'profile.MEDIUM = ',
                    '',
                    '## Main shader settings screen',
                    'screen = \\',
                    '    <profile> <empty>',
                ].join('\n') + nl,
            },
            {
                rel: `${shadersDirName}/lang/en_US.lang`,
                content: [
                    '## Language format v1.0.0',
                    'profile.MEDIUM = Medium (Default)',
                ].join('\n') + nl,
            },
            {
                rel: `${shadersDirName}/final.vsh`,
                content: [
                    `#version ${glslVersion}`,
                    '',
                    'noperspective out vec2 texCoord;',
                    '',
                    'void main(){',
                    '    texCoord = gl_MultiTexCoord0.xy;',
                    '    gl_Position = vec4(gl_Vertex.xy * 2.0 - 1.0, 0.0, 1.0);',
                    '}',
                ].join('\n') + nl,
            },
            {
                rel: `${shadersDirName}/final.fsh`,
                content: [
                    `#version ${glslVersion}`,
                    '',
                    '/* RENDERTARGETS: 0 */',
                    'layout(location = 0) out vec4 colOut0;',
                    '',
                    'noperspective in vec2 texCoord;',
                    'uniform sampler2D colortex0;',
                    '',
                    'void main(){',
                    '    colOut0 = vec4(texelFetch(colortex0, ivec2(gl_FragCoord.xy), 0).rgb, 1.0);',
                    '}',
                ].join('\n') + nl,
            },
        );
    }
    console.log(`\nStarter files to scaffold (${scaffoldFiles.length}):`);
    for (const sf of scaffoldFiles) console.log(`  [PLAN]  ${sf.rel}`);
}

if (apply) {
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    fs.writeFileSync(configPath, JSON.stringify(generatedConfig, null, 2) + (trailingNewline ? '\n' : ''), 'utf8');
    for (const sf of scaffoldFiles) {
        const dest = path.resolve(ROOT, sf.rel);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, sf.content, 'utf8');
    }
    console.log('\nSetup complete! Run "node tools/dev-server.mjs" or "node tools/validate-pack.mjs" to begin.');
} else {
    console.log('\n[DRY RUN] No files written. Re-run with --apply to save tools/pack.config.json.');
}