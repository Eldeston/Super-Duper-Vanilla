# Super Duper Vanilla Documentation

Super Duper Vanilla (SDV) is a performance-first Minecraft shader pack for Iris. This page is the documentation entry point—each topic below links to its dedicated reference under `.docs/`.

> [!NOTE]
> Parts of this documentation were written with AI assistance. The shader source under `shaders/` is always authoritative—if a document and the source disagree, trust the source and report the mismatch.

## Documentation Map

| Document | Description |
|---|---|
| [ARCHITECTURE.md](.docs/ARCHITECTURE.md) | Hybrid rendering pipeline, pack properties, and custom uniforms |
| [PROGRAMS.md](.docs/PROGRAMS.md) | Shader program catalog, shading tiers, composite enable rules, and file tree |
| [BUFFERS.md](.docs/BUFFERS.md) | 8-target Main Bus architecture, data flow diagrams, formats, and lane rules |
| [FEATURES.md](.docs/FEATURES.md) | Feature-to-source-file catalog |
| [SETTINGS.md](.docs/SETTINGS.md) | Player-facing shader menu guide, profiles, and developer constants |
| [DIMENSION.md](.docs/DIMENSION.md) | Per-dimension system: `world.glsl`, resolver, adapters, and vanilla presets |
| [IPBR.md](.docs/IPBR.md) | Integrated PBR: block/entity ID ranges, material rules, and adding materials |
| [MODS.md](.docs/MODS.md) | Supported, incomplete, and incompatible mod compatibility list |
| [OPTIMIZATION.md](.docs/OPTIMIZATION.md) | Profiling workflow, optimization techniques, and per-effect cost map |
| [Shader Developer Toolkit](https://github.com/Eldeston/Shader-Developer-Toolkit) | Standalone workflow guide, live verification server, menu/translator UI, and CLI scripts |
| [LEGACY.md](.docs/LEGACY.md) | Archived historical documentation snapshot |

## Project Overview

- **Documented version**: `1.3.9.h3`
- **Target loader**: Iris `1.6.10+` on Minecraft `1.18.2+` (Windows/Linux Intel, AMD, NVIDIA; Apple M1)
- **GLSL profile**: GLSL 3.30 Compatibility (`gbuffers_line` uses GLSL 3.30 Core)
- **OptiFine status**: Maintenance ended with SDV `1.3.7`; incompatible by `1.4.0`
- **Main language file**: [`shaders/lang/en_US.lang`](shaders/lang/en_US.lang) (format `v1.1.6`)

## At a Glance

### Pipeline & Buffers
SDV uses a **hybrid forward/deferred** pipeline across five stages:

```text
Shadow -> Gbuffers (forward direct light + G-buffer) -> Deferred (SSAO, sky, SSR/SSGI, outlines, fog) -> Composite 0-14 -> Final
```

- **8 color targets** (`colortex0`–`colortex7`) act as a shared main bus (`colortex4` and `colortex6` at half resolution; `colortex7` at `1 × 1`). Unused composite passes disable themselves in [`shaders/shaders.properties`](shaders/shaders.properties).
- See [ARCHITECTURE.md](.docs/ARCHITECTURE.md), [PROGRAMS.md](.docs/PROGRAMS.md), and [BUFFERS.md](.docs/BUFFERS.md) for the full stage breakdown, program catalog, and bus diagrams.

### Features & Materials
- **Materials**: Off, Basic PBR, Integrated PBR (inferred from vanilla albedo + block/entity IDs), and LabPBR 1.3 (resource-pack materials with optional POM and slope normals), plus rain wetness and stylized water, lava, and sculk. See [FEATURES.md](.docs/FEATURES.md) and [IPBR.md](.docs/IPBR.md).
- **Lighting & Atmosphere**: Shadow mapping with colored shadows, underwater caustics, directional sky occlusion, SSAO, SSR, experimental SSGI, DDA voxel clouds, half-res volumetric lighting, and terrain/water/weather animation.
- **Post-Processing**: FXAA, TAA, Lite TAA + FXAA, motion blur, depth of field, bloom, lens flare, auto exposure, Reinhard-Jodie extended tonemapping, outlines, retro filter, chromatic aberration, and sharpening.

### Settings & Dimensions
- Five inheriting profiles (**Potato**, **Low**, **Medium (Default)**, **High**, **Ultra**) plus player-facing screens for Post, Lighting, Atmospherics, World, PBR, and Configuration. See [SETTINGS.md](.docs/SETTINGS.md).
- Eight dimension folders (`world0`, `world-1`, `world1`, Dimensional Doors `world-2`–`world-4`, Undergarden `world-5`, and wildcard `world999`) share the same 59 per-dimension menu options resolved at compile time. See [DIMENSION.md](.docs/DIMENSION.md).

### Mod Integrations
- Dedicated integrations for **Distant Horizons**, **Voxy**, **Colorwheel (Create / Flywheel)**, **Physics Mod**, and **Dimensional Doors**, plus broad iPBR block and entity coverage. See [MODS.md](.docs/MODS.md).
- **Known incompatibilities**: Ad Astra and AstroCraft misalign celestial bodies; Nuit has visual issues (all low priority).

## Contributing & Compatibility Notes

- **Code & performance priorities**: Performance and resource minimization take priority over maximum quality. Test changes in-game before opening a PR; see [CONTRIBUTION.md](CONTRIBUTION.md), [OPTIMIZATION.md](.docs/OPTIMIZATION.md), and the [Developer Workflow Guide](https://github.com/Eldeston/Shader-Developer-Toolkit#developer-workflow-guide).
- **Platform caveats**: Older AMD graphics drivers may show visual issues; Pojav Launcher is unofficial.
- **Translations & credits**: See [CONTRIBUTION.md](CONTRIBUTION.md#translation), [TRANSLATORS.md](TRANSLATORS.md), and [CONTRIBUTORS.md](CONTRIBUTORS.md).
- **Open work**: See [TODO.md](TODO.md).

## References

- [GLSL 3.30 Specification](https://registry.khronos.org/OpenGL/specs/gl/GLSLangSpec.3.30.pdf)
- [Iris Docs (`shaders.properties`)](https://shaders.properties/current/reference/overview/)
- [shaderLABS Wiki](https://shaderlabs.org/wiki/Main_Page)
- [Colorwheel / Flywheel Docs](https://djefrey.github.io/colorwheel/whatis/flywheel/)
- [CONTRIBUTION.md](CONTRIBUTION.md)