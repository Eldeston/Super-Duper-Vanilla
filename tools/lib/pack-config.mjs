/**
 * Shared pack-agnostic configuration, GLSL version resolver, and data-driven template generator.
 * Works out of the box with Super Duper Vanilla (tools/pack.config.json) or any other
 * Iris/modded shaderpack (via pack.config.json programPresets, auto-detection, or CLI overrides).
 */

import fs from 'node:fs';
import path from 'node:path';

export const NUMBERED_STAGES = new Set([
    'composite',
    'deferred',
    'prepare',
    'begin',
    'setup',
    'shadowcomp',
]);

export const DEFAULT_WORLD_WRAPPER_EXTS = ['vsh', 'fsh', 'gsh', 'tcs', 'tes', 'csh', 'glsl', 'json'];

/**
 * Returns true if a filename inside a world directory is a mirrored program/mod wrapper.
 * Supports arbitrary mod extensions via extraExts (from pack.config.json extraWrapperExts).
 */
export function isWorldWrapperFile(fileName, extraExts = []) {
    if (fileName === 'world.glsl') return false;
    const ext = path.extname(fileName).slice(1).toLowerCase();
    if (!ext) return false;
    return DEFAULT_WORLD_WRAPPER_EXTS.includes(ext) || extraExts.includes(ext);
}

// Built-in OpenGL / Iris spec rules (independent of any specific shaderpack or mod)
const BUILTIN_STAGE_RULES = {
    gbuffers_line: {
        requireProfile: 'core',
        minVersion: 330,
        reason: 'Iris/Minecraft gbuffers_line requires core profile (GLSL >= 330 core)',
    },
};

const BUILTIN_EXT_MIN_VERSION = {
    csh: { minVersion: 430, reason: 'Compute shaders (.csh) require GLSL >= 430' },
    comp: { minVersion: 430, reason: 'Compute shaders (.comp) require GLSL >= 430' },
    tcs: { minVersion: 400, reason: 'Tessellation control shaders (.tcs) require GLSL >= 400' },
    tes: { minVersion: 400, reason: 'Tessellation evaluation shaders (.tes) require GLSL >= 400' },
};

// Generic fallback presets used when pack.config.json does not define programPresets
const DEFAULT_PROGRAM_PRESETS = [
    { name: 'gbuffers', match: '^gbuffers_', stages: ['vsh', 'fsh'], template: 'gbuffer', rendertargets: '0,1,2,3', defines: ['GBUFFERS'] },
    { name: 'shadow', match: '^shadow(_|$)', stages: ['vsh', 'fsh'], template: 'shadow', rendertargets: '0', defines: ['SHADOW'] },
    { name: 'fullscreen', match: '^(composite|deferred|prepare|begin|setup|shadowcomp|final)', stages: ['vsh', 'fsh'], template: 'fullscreen', rendertargets: '0' },
];

export function parseArgs(argv) {
    const flags = {};
    const positional = [];
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a.startsWith('--')) {
            const eq = a.indexOf('=');
            if (eq !== -1) {
                const key = a.slice(2, eq);
                const val = a.slice(eq + 1);
                flags[key] = flags[key] !== undefined
                    ? (Array.isArray(flags[key]) ? [...flags[key], val] : [flags[key], val])
                    : val;
            } else {
                const key = a.slice(2);
                const next = argv[i + 1];
                if (next !== undefined && !next.startsWith('--')) {
                    flags[key] = flags[key] !== undefined
                        ? (Array.isArray(flags[key]) ? [...flags[key], next] : [flags[key], next])
                        : next;
                    i++;
                } else {
                    flags[key] = true;
                }
            }
        } else {
            positional.push(a);
        }
    }
    return { flags, positional };
}

export function loadPackConfig(rootDir, cliFlags = {}) {
    const configPath = cliFlags.config
        ? path.resolve(rootDir, cliFlags.config)
        : path.join(rootDir, 'tools', 'pack.config.json');

    let fileCfg = {};
    if (fs.existsSync(configPath)) {
        fileCfg = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    }

    const shadersDirName = cliFlags['shaders-dir'] || fileCfg.shadersDir || 'shaders';
    const shadersDir = path.resolve(rootDir, shadersDirName);
    if (!fs.existsSync(shadersDir)) {
        throw new Error(`Shaders directory not found: ${shadersDir}`);
    }

    const worldDirs = fs.readdirSync(shadersDir, { withFileTypes: true })
        .filter((d) => d.isDirectory() && /^world-?\d+$/.test(d.name))
        .map((d) => d.name)
        .sort();

    const mainDirName = cliFlags['main-dir'] || fileCfg.mainDir || 'main';
    const hasMainDir = fs.existsSync(path.join(shadersDir, mainDirName));
    const layout = cliFlags.layout || fileCfg.layout || (hasMainDir ? 'wrapper-main' : 'flat');

    let glslVersion = cliFlags.glsl || fileCfg.glslVersion || null;
    if (!glslVersion) {
        glslVersion = detectGlslVersion(shadersDir, worldDirs) || '330 compatibility';
    }

    return {
        rootDir,
        shadersDir,
        shadersDirName,
        layout,
        mainDirName,
        mainDir: path.join(shadersDir, mainDirName),
        worldDirs,
        referenceWorld: fileCfg.referenceWorld || (worldDirs.includes('world0') ? 'world0' : worldDirs[0] || null),
        glslVersion,
        trailingNewline: fileCfg.trailingNewline ?? false,
        extraWrapperExts: (fileCfg.extraWrapperExts || []).map((e) => String(e).replace(/^\./, '').toLowerCase()),
        includeHeader: fileCfg.includeHeader || [],
        mainSubdirs: fileCfg.mainSubdirs || {},
        stageOverrides: fileCfg.stageOverrides || {},
        programPresets: Array.isArray(fileCfg.programPresets) ? fileCfg.programPresets : DEFAULT_PROGRAM_PRESETS,
        forceGlsl: Boolean(cliFlags['force-glsl']),
    };
}

function detectGlslVersion(shadersDir, worldDirs) {
    const searchDir = worldDirs.length > 0 ? path.join(shadersDir, worldDirs[0]) : shadersDir;
    if (!fs.existsSync(searchDir)) return null;
    for (const f of fs.readdirSync(searchDir)) {
        if (!/\.(vsh|fsh|csh)$/i.test(f) || f.startsWith('gbuffers_line')) continue;
        const m = fs.readFileSync(path.join(searchDir, f), 'utf8').match(/^\s*#version\s+(.+)$/m);
        if (m) return m[1].trim();
    }
    return null;
}

export function parseGlslVersion(verStr) {
    const m = String(verStr).trim().match(/^(\d+)(?:\s+(core|compatibility))?$/i);
    if (!m) return { number: 330, profile: 'compatibility', raw: verStr };
    return {
        number: Number(m[1]),
        profile: (m[2] || 'compatibility').toLowerCase(),
        raw: `${m[1]}${m[2] ? ' ' + m[2].toLowerCase() : ''}`,
    };
}

/**
 * Resolves a program's behavior from:
 *   1) Explicit CLI options (--preset, --stages, --no-version, --root, --subdir, --template, --entry, --define, --rendertargets)
 *   2) Exact stageOverrides[programName] in pack.config.json
 *   3) First matching rule in pack.config.json programPresets[]
 *   4) Generic fallback (works for ANY mod/niche program without editing config!)
 */
export function resolveProgramProfile(cfg, programName, opts = {}) {
    const override = cfg.stageOverrides[programName] || {};
    let preset = null;

    if (opts.preset) {
        preset = cfg.programPresets.find((p) => p.name === opts.preset);
        if (!preset) {
            const available = cfg.programPresets.map((p) => p.name).join(', ') || '(none)';
            throw new Error(`Unknown preset "${opts.preset}". Available presets: ${available}`);
        }
    } else {
        for (const p of cfg.programPresets) {
            if (p.match && new RegExp(p.match).test(programName)) {
                preset = p;
                break;
            }
        }
    }

    // Program kind: explicit --kind (gbuffer | deferred | shadow | compute | custom) > preset.kind > inferred
    const reqKind = opts.kind && opts.kind !== 'auto' ? String(opts.kind).toLowerCase() : null;
    let kind = reqKind || override.kind || preset?.kind || null;
    if (!kind) {
        const lower = programName.toLowerCase();
        if (lower.startsWith('gbuffers_') || lower.includes('_gbuffer') || lower.includes('terrain') || lower.includes('water') || lower.includes('translucent') || lower.includes('opaque')) {
            kind = 'gbuffer';
        } else if (lower === 'shadow' || lower.startsWith('shadow_') || lower.includes('_shadow')) {
            kind = 'shadow';
        } else if (lower === 'final' || [...NUMBERED_STAGES].some((s) => parsePassStem(s, programName))) {
            kind = 'deferred';
        } else {
            kind = 'deferred';
        }
    }

    const stagesRaw = opts.stages
        ? String(opts.stages).split(',').map((s) => s.trim().replace(/^\./, '').toLowerCase()).filter(Boolean)
        : (override.stages || preset?.stages || (kind === 'compute' ? ['csh'] : ['vsh', 'fsh']));

    const omitVersion = opts.noVersion !== undefined
        ? Boolean(opts.noVersion)
        : Boolean(override.omitVersion ?? preset?.omitVersion ?? false);

    const omitVersionReason = opts.noVersion
        ? '--no-version requested'
        : (override.reason || preset?.omitVersionReason || 'Mod/stage injects its own #version header');

    const rootLevel = opts.root !== undefined
        ? Boolean(opts.root)
        : Boolean(override.rootLevel ?? preset?.rootLevel ?? false);

    // Determine mainSubdir: CLI --subdir > override > preset > mainSubdirs prefix map > kind default
    let mainSubdir = '';
    if (opts.subdir !== undefined) {
        mainSubdir = String(opts.subdir).replace(/^\/+|\/+$/g, '');
    } else if (override.mainSubdir !== undefined) {
        mainSubdir = override.mainSubdir;
    } else if (preset?.mainSubdir !== undefined) {
        mainSubdir = preset.mainSubdir;
    } else {
        for (const [prefix, sub] of Object.entries(cfg.mainSubdirs)) {
            if (programName.startsWith(prefix)) {
                mainSubdir = sub;
                break;
            }
        }
        if (!mainSubdir && reqKind === 'gbuffer') mainSubdir = 'gbuffers';
        else if (!mainSubdir && reqKind === 'shadow') mainSubdir = 'shadow';
    }

    // Template kind or external file path
    let template = opts.template || override.template || preset?.template || null;
    if (!template || (reqKind && !opts.template)) {
        if (stagesRaw.length === 1 && stagesRaw[0] === 'json') template = 'json';
        else if (kind === 'compute' || stagesRaw.every((s) => s === 'csh' || s === 'comp')) template = 'compute';
        else if (opts.entry) template = 'custom_entry';
        else if (kind === 'gbuffer') template = preset?.template === 'clrwl_gbuffer' ? 'clrwl_gbuffer' : 'gbuffer';
        else if (kind === 'shadow') template = preset?.template === 'clrwl_shadow' ? 'clrwl_shadow' : 'shadow';
        else if (kind === 'deferred') template = 'fullscreen';
        else template = 'minimal';
    }

    const entryPoint = opts.entry || override.entryPoint || preset?.entryPoint || null;
    const defaultRt = kind === 'gbuffer' ? '0,1,2,3' : '0';
    const rendertargets = String(opts.rendertargets || override.rendertargets || preset?.rendertargets || defaultRt);

    // Program property defines: preset curated defines OR kind base define + CLI --define (supports NAME or NAME=VALUE)
    const cliDefines = [];
    if (opts.define) {
        const list = Array.isArray(opts.define) ? opts.define : [opts.define];
        for (const item of list) {
            for (const tok of String(item).split(',').map((s) => s.trim()).filter(Boolean)) {
                cliDefines.push(tok.replace(/^(\S+)=/, '$1 '));
            }
        }
    }
    let baseDefines = preset?.defines ? [...preset.defines] : [];
    if (baseDefines.length === 0) {
        if (kind === 'gbuffer') baseDefines = ['GBUFFERS'];
        else if (kind === 'shadow') baseDefines = ['SHADOW'];
    }
    const defines = [...new Set([...baseDefines, ...cliDefines])];

    return {
        presetName: preset?.name || 'generic',
        kind,
        stages: stagesRaw,
        omitVersion,
        omitVersionReason,
        rootLevel,
        mainSubdir,
        template,
        entryPoint,
        rendertargets,
        defines,
        stripPrefixForSubMacro: preset?.stripPrefixForSubMacro || null,
        reminder: override.reminder || preset?.reminder || null,
    };
}

/**
 * Resolves the effective GLSL #version for a specific program + file extension,
 * honoring pack.config.json stageOverrides, presets, and documented Iris/OpenGL requirements.
 */
export function resolveGlslForProgram(cfg, programName, ext, profile = null) {
    const prof = profile || resolveProgramProfile(cfg, programName);
    if (ext === 'json') {
        return { version: null, omitVersion: true, notes: ['JSON config file'] };
    }
    if (prof.omitVersion && !cfg.forceGlsl) {
        return { version: null, omitVersion: true, notes: [prof.omitVersionReason] };
    }

    const baseName = programName.replace(/_[a-z]$/i, '');
    const notes = [];
    let resolved = parseGlslVersion(cfg.glslVersion);

    if (cfg.forceGlsl) {
        return { version: resolved.raw, omitVersion: false, notes: ['--force-glsl applied'] };
    }

    const override = cfg.stageOverrides[programName] || cfg.stageOverrides[baseName];
    if (override?.glslVersion) {
        resolved = parseGlslVersion(override.glslVersion);
        notes.push(override.reason || `pack.config.json override -> ${resolved.raw}`);
    }

    const stageRule = BUILTIN_STAGE_RULES[programName] || BUILTIN_STAGE_RULES[baseName];
    if (stageRule) {
        let changed = false;
        if (stageRule.minVersion && resolved.number < stageRule.minVersion) {
            resolved.number = stageRule.minVersion;
            changed = true;
        }
        if (stageRule.requireProfile && resolved.profile !== stageRule.requireProfile) {
            resolved.profile = stageRule.requireProfile;
            changed = true;
        }
        if (changed) notes.push(stageRule.reason);
    }

    const extRule = BUILTIN_EXT_MIN_VERSION[ext];
    if (extRule && resolved.number < extRule.minVersion) {
        resolved.number = extRule.minVersion;
        notes.push(extRule.reason);
    }

    return { version: `${resolved.number} ${resolved.profile}`, omitVersion: false, notes };
}

export function formatPassName(stage, index, suffix = '') {
    if (index < 0 || index > 99) {
        throw new Error(`Iris pass index out of valid range [0..99]: ${stage}${index}`);
    }
    return index === 0 ? `${stage}${suffix}` : `${stage}${index}${suffix}`;
}

export function parsePassStem(stage, stem) {
    const rx = new RegExp(`^${stage}(\\d+)?(_[a-z])?$`);
    const m = stem.match(rx);
    if (!m) return null;
    if (m[1] !== undefined && Number(m[1]) === 0) return null;
    return {
        stage,
        index: m[1] === undefined ? 0 : Number(m[1]),
        suffix: m[2] || '',
    };
}

export function getMainIncludePath(cfg, programName, profile = null) {
    const prof = profile || resolveProgramProfile(cfg, programName);
    const ext = (prof.stages.length === 1 && prof.stages[0] === 'json') ? 'json' : 'glsl';
    const sub = prof.mainSubdir ? `${prof.mainSubdir}/` : '';
    return `/${cfg.mainDirName}/${sub}${programName}.${ext}`;
}

export function getWrapperDefines(programName, ext, profile = null) {
    const extMap = {
        vsh: 'VERTEX',
        vert: 'VERTEX',
        fsh: 'FRAGMENT',
        frag: 'FRAGMENT',
        glsl: 'FRAGMENT',
        gsh: 'GEOMETRY',
        geom: 'GEOMETRY',
        tcs: 'TESS_CONTROL',
        tes: 'TESS_EVAL',
        csh: 'COMPUTE',
        comp: 'COMPUTE',
    };
    const stageMacro = extMap[ext] || ext.toUpperCase();
    const lines = [];

    // Numbered deferred/composite stages always use integer defines (e.g. #define COMPOSITE 4)
    for (const s of NUMBERED_STAGES) {
        const parsed = parsePassStem(s, programName);
        if (parsed) {
            lines.push(`#define ${s.toUpperCase()} ${parsed.index}`);
            for (const d of profile?.defines || []) lines.push(`#define ${d}`);
            lines.push(`#define ${stageMacro}`);
            return lines;
        }
    }

    const extra = profile?.defines || [];
    const extraKeys = new Set(extra.map((d) => d.split(/\s+/)[0]));
    for (const d of extra) lines.push(`#define ${d}`);

    // Curated program sub-macro (e.g. gbuffers_terrain -> TERRAIN, physics_ocean -> OCEAN, voxy_opaque -> VOXY_TERRAIN)
    let progMacro = programName.toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    const stripPref = profile?.stripPrefixForSubMacro;
    if (stripPref && programName.startsWith(stripPref)) {
        progMacro = programName.slice(stripPref.length).toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    } else if (programName.startsWith('gbuffers_')) {
        progMacro = programName.slice('gbuffers_'.length).toUpperCase();
    } else if (programName.startsWith('shadow_')) {
        progMacro = programName.slice('shadow_'.length).toUpperCase();
    } else if (programName === 'voxy_opaque') {
        progMacro = 'VOXY_TERRAIN';
    } else if (programName === 'clrwl_gbuffers') {
        progMacro = 'CLRWL_TERRAIN';
    }

    if (progMacro && !extraKeys.has(progMacro)) {
        lines.push(`#define ${progMacro}`);
    }

    lines.push(`#define ${stageMacro}`);
    return lines;
}

export function renderWrapperSource(cfg, programName, ext, profile = null) {
    const prof = profile || resolveProgramProfile(cfg, programName);
    const mainInc = getMainIncludePath(cfg, programName, prof);

    // JSON wrapper (e.g. voxy.json or any future mod config json)
    if (ext === 'json') {
        return `#include "${mainInc}"` + (cfg.trailingNewline ? '\n' : '');
    }

    const { version, omitVersion } = resolveGlslForProgram(cfg, programName, ext, prof);
    const labelMap = {
        vsh: 'Vertex',
        vert: 'Vertex',
        fsh: 'Fragment',
        frag: 'Fragment',
        glsl: 'Fragment',
        gsh: 'Geometry',
        geom: 'Geometry',
        tcs: 'Tessellation Control',
        tes: 'Tessellation Evaluation',
        csh: 'Compute',
        comp: 'Compute',
    };
    const defines = getWrapperDefines(programName, ext, prof);
    const lines = [];
    if (!omitVersion) {
        lines.push(`// ${labelMap[ext] || ext} GL version`, `#version ${version}`, '');
    }
    lines.push(...defines, '', ...cfg.includeHeader, `#include "${mainInc}"`);
    return lines.join('\n') + (cfg.trailingNewline ? '\n' : '');
}

function renderCustomTemplateFile(cfg, templatePath, programName, rendertargets, entryPoint) {
    const full = path.resolve(cfg.rootDir, templatePath);
    if (!fs.existsSync(full)) {
        throw new Error(`Custom template file not found: ${full}`);
    }
    let text = fs.readFileSync(full, 'utf8');
    text = text
        .replace(/\{\{PROGRAM\}\}/g, programName)
        .replace(/\{\{RENDERTARGETS\}\}/g, rendertargets)
        .replace(/\{\{ENTRY_POINT\}\}/g, entryPoint || 'void main()');
    return text.replace(/\n+$/, '') + (cfg.trailingNewline ? '\n' : '');
}

const BUILTIN_TEMPLATES = new Set([
    'fullscreen',
    'gbuffer',
    'shadow',
    'clrwl_gbuffer',
    'clrwl_shadow',
    'compute',
    'custom_entry',
    'minimal',
    'json',
]);

export function renderMainSource(cfg, programName, stages, rendertargets = '0', profile = null) {
    const prof = profile || resolveProgramProfile(cfg, programName);
    const tpl = prof.template;
    const rtList = String(rendertargets).split(',').map((s) => s.trim()).filter(Boolean);

    // Support arbitrary external template files
    if (tpl && !BUILTIN_TEMPLATES.has(tpl)) {
        return renderCustomTemplateFile(cfg, tpl, programName, rtList.join(','), prof.entryPoint);
    }

    if (tpl === 'json' || (stages.length === 1 && stages[0] === 'json')) {
        return JSON.stringify({ comment: `Config for ${programName}` }, null, 2) + (cfg.trailingNewline ? '\n' : '');
    }

    const parts = [`/// Program: ${programName}`, ''];

    // Generic custom entry-point shader (works for Voxy or ANY mod hook with non-main() entry point)
    if (tpl === 'custom_entry') {
        const sig = prof.entryPoint || 'void main()';
        parts.push(
            `/// -------------------------------- /// Custom Entry Shader (${prof.presetName}) /// -------------------------------- ///`,
            '',
            '#ifdef FRAGMENT',
            ...rtList.map((rt, idx) => `    layout(location = ${idx}) out vec4 colOut${idx}; // colortex${rt}`),
            '',
            `    ${sig}{`,
            '        // TODO: implement custom mod shader entry point',
            '        colOut0 = vec4(1.0);',
            '    }',
            '#endif',
        );
        return parts.join('\n') + (cfg.trailingNewline ? '\n' : '');
    }

    if (stages.includes('vsh') || stages.includes('vert')) {
        parts.push('/// -------------------------------- /// Vertex Shader /// -------------------------------- ///', '', '#ifdef VERTEX');
        if (tpl === 'fullscreen') {
            parts.push(
                '    noperspective out vec2 texCoord;',
                '',
                '    void main(){',
                '        texCoord = gl_MultiTexCoord0.xy;',
                '        gl_Position = vec4(gl_Vertex.xy * 2.0 - 1.0, 0.0, 1.0);',
                '    }',
            );
        } else if (tpl === 'shadow' || tpl === 'clrwl_shadow') {
            parts.push(
                '    out vec2 texCoord;',
                '',
                '    #include "/lib/lighting/shdDistort.glsl"',
                '',
                '    void main(){',
                '        texCoord = (gl_TextureMatrix[0] * gl_MultiTexCoord0).xy;',
                '        vec3 vertexShdViewPos = mat3(gl_ModelViewMatrix) * gl_Vertex.xyz + gl_ModelViewMatrix[3].xyz;',
                '        gl_Position.xyz = getMatScale(mat3(gl_ProjectionMatrix)) * vertexShdViewPos;',
                '        gl_Position.z += gl_ProjectionMatrix[3].z;',
                '        gl_Position.w = 1.0;',
                '        gl_Position.xyz = getShdClipDistort(gl_Position.xyz);',
                '    }',
            );
        } else {
            parts.push(
                '    out vec2 texCoord;',
                '    out vec4 vertexColor;',
                '',
                '    void main(){',
                '        texCoord = (gl_TextureMatrix[0] * gl_MultiTexCoord0).xy;',
                '        vertexColor = gl_Color;',
                '        gl_Position = gl_ModelViewProjectionMatrix * gl_Vertex;',
                '    }',
            );
        }
        parts.push('#endif', '');
    }

    if (stages.includes('gsh') || stages.includes('geom')) {
        parts.push(
            '/// -------------------------------- /// Geometry Shader /// -------------------------------- ///',
            '',
            '#ifdef GEOMETRY',
            '    layout(triangles) in;',
            '    layout(triangle_strip, max_vertices = 3) out;',
            '',
            '    void main(){',
            '        for(int i = 0; i < 3; i++){',
            '            gl_Position = gl_in[i].gl_Position;',
            '            EmitVertex();',
            '        }',
            '        EndPrimitive();',
            '    }',
            '#endif',
            '',
        );
    }

    if (stages.includes('fsh') || stages.includes('frag') || stages.includes('glsl')) {
        parts.push('/// -------------------------------- /// Fragment Shader /// -------------------------------- ///', '', '#ifdef FRAGMENT');
        if (tpl === 'clrwl_shadow') {
            parts.push(
                '    /* RENDERTARGETS: 0 */',
                '    layout(location = 0) out vec4 shadowColOut; // shadowcolor0',
                '',
                '    in vec2 texCoord;',
                '    uniform sampler2D gtexture;',
                '',
                '    void main(){',
                '        vec4 clrwlAlbedo = textureLod(gtexture, texCoord, 0);',
                '        vec2 clrwlLightMap;',
                '        vec4 clrwlOverlayColor;',
                '        float clrwlAO;',
                '        clrwl_computeFragment(clrwlAlbedo, clrwlAlbedo, clrwlLightMap, clrwlAO, clrwlOverlayColor);',
                '        if(clrwlAlbedo.a < ALPHA_THRESHOLD){ discard; return; }',
                '        shadowColOut = vec4(0.0, 0.0, 0.0, 1.0);',
                '    }',
            );
        } else if (tpl === 'clrwl_gbuffer') {
            parts.push(
                `    /* RENDERTARGETS: ${rtList.join(',')} */`,
                ...rtList.map((rt, idx) => `    layout(location = ${idx}) out vec4 colOut${idx}; // colortex${rt}`),
                '',
                '    in vec2 texCoord;',
                '    uniform sampler2D gtexture;',
                '',
                '    void main(){',
                '        vec4 clrwlAlbedo = textureLod(gtexture, texCoord, 0);',
                '        vec2 clrwlLightMap;',
                '        vec4 clrwlOverlayColor;',
                '        float clrwlAO;',
                '        clrwl_computeFragment(clrwlAlbedo, clrwlAlbedo, clrwlLightMap, clrwlAO, clrwlOverlayColor);',
                '        if(clrwlAlbedo.a < ALPHA_THRESHOLD){ discard; return; }',
                '        colOut0 = clrwlAlbedo;',
                '    }',
            );
        } else if (tpl === 'shadow') {
            parts.push(
                '    /* RENDERTARGETS: 0 */',
                '    layout(location = 0) out vec3 shadowColOut; // shadowcolor0',
                '',
                '    in vec2 texCoord;',
                '    uniform sampler2D gtexture;',
                '',
                '    void main(){',
                '        if(textureLod(gtexture, texCoord, 0).a < ALPHA_THRESHOLD){ discard; return; }',
                '        shadowColOut = vec3(0.0);',
                '    }',
            );
        } else if (tpl === 'gbuffer') {
            parts.push(
                `    /* RENDERTARGETS: ${rtList.join(',')} */`,
                ...rtList.map((rt, idx) => `    layout(location = ${idx}) out vec4 colOut${idx}; // colortex${rt}`),
                '',
                '    in vec2 texCoord;',
                '    in vec4 vertexColor;',
                '    uniform sampler2D gtexture;',
                '',
                '    void main(){',
                '        vec4 albedo = textureLod(gtexture, texCoord, 0) * vertexColor;',
                '        if(albedo.a < ALPHA_THRESHOLD){ discard; return; }',
                '        colOut0 = albedo;',
                '    }',
            );
        } else if (tpl === 'fullscreen') {
            parts.push(
                `    /* RENDERTARGETS: ${rtList.join(',')} */`,
                ...rtList.map((rt, idx) => `    layout(location = ${idx}) out vec3 colOut${idx}; // colortex${rt}`),
                '',
                '    noperspective in vec2 texCoord;',
                '    uniform sampler2D colortex0;',
                '',
                '    void main(){',
                '        ivec2 screenTexelCoord = ivec2(gl_FragCoord.xy);',
                '        colOut0 = texelFetch(colortex0, screenTexelCoord, 0).rgb;',
                '    }',
            );
        } else {
            const sig = prof.entryPoint || 'void main()';
            parts.push(
                `    /* RENDERTARGETS: ${rtList.join(',')} */`,
                ...rtList.map((rt, idx) => `    layout(location = ${idx}) out vec4 colOut${idx}; // colortex${rt}`),
                '',
                `    ${sig}{`,
                '        // TODO: implement shader stage',
                '        colOut0 = vec4(1.0);',
                '    }',
            );
        }
        parts.push('#endif', '');
    }

    if (stages.includes('csh') || stages.includes('comp')) {
        parts.push(
            '/// -------------------------------- /// Compute Shader /// -------------------------------- ///',
            '',
            '#ifdef COMPUTE',
            '    layout(local_size_x = 16, local_size_y = 16, local_size_z = 1) in;',
            '',
            `    ${prof.entryPoint || 'void main()'}{`,
            '        // TODO: implement compute pass',
            '    }',
            '#endif',
        );
    }

    return parts.join('\n').replace(/\n+$/, '') + (cfg.trailingNewline ? '\n' : '');
}

export function renderFlatStageSource(cfg, programName, ext, rendertargets = '0', profile = null) {
    const prof = profile || resolveProgramProfile(cfg, programName);
    const tpl = prof.template;
    const rtList = String(rendertargets).split(',').map((s) => s.trim()).filter(Boolean);

    if (tpl && !BUILTIN_TEMPLATES.has(tpl)) {
        return renderCustomTemplateFile(cfg, tpl, programName, rtList.join(','), prof.entryPoint);
    }
    if (ext === 'json') {
        return JSON.stringify({ comment: `Config for ${programName}` }, null, 2) + (cfg.trailingNewline ? '\n' : '');
    }

    const { version, omitVersion } = resolveGlslForProgram(cfg, programName, ext, prof);
    const lines = omitVersion ? [] : [`#version ${version}`, ''];

    if (tpl === 'custom_entry') {
        lines.push(
            ...rtList.map((rt, i) => `layout(location = ${i}) out vec4 colOut${i}; // colortex${rt}`),
            '',
            `${prof.entryPoint || 'void main()'}{`,
            '    // TODO: implement custom mod shader entry point',
            '    colOut0 = vec4(1.0);',
            '}',
        );
    } else if (ext === 'vsh' || ext === 'vert') {
        if (tpl === 'fullscreen') {
            lines.push(
                'noperspective out vec2 texCoord;',
                '',
                'void main(){',
                '    texCoord = gl_MultiTexCoord0.xy;',
                '    gl_Position = vec4(gl_Vertex.xy * 2.0 - 1.0, 0.0, 1.0);',
                '}',
            );
        } else {
            lines.push(
                'out vec2 texCoord;',
                'out vec4 vertexColor;',
                '',
                'void main(){',
                '    texCoord = (gl_TextureMatrix[0] * gl_MultiTexCoord0).xy;',
                '    vertexColor = gl_Color;',
                '    gl_Position = gl_ModelViewProjectionMatrix * gl_Vertex;',
                '}',
            );
        }
    } else if (ext === 'fsh' || ext === 'frag' || ext === 'glsl') {
        lines.push(
            `/* RENDERTARGETS: ${rtList.join(',')} */`,
            ...rtList.map((rt, i) => `layout(location = ${i}) out vec4 colOut${i}; // colortex${rt}`),
            '',
            `${prof.entryPoint || 'void main()'}{`,
            '    colOut0 = vec4(1.0);',
            '}',
        );
    } else if (ext === 'csh' || ext === 'comp') {
        lines.push(
            'layout(local_size_x = 16, local_size_y = 16, local_size_z = 1) in;',
            '',
            `${prof.entryPoint || 'void main()'}{`,
            '    // TODO: implement compute pass',
            '}',
        );
    } else {
        lines.push(`${prof.entryPoint || 'void main()'}{`, '    // TODO', '}');
    }

    return lines.join('\n') + (cfg.trailingNewline ? '\n' : '');
}