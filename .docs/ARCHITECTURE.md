# Pipeline Architecture

**Scope**: Hybrid rendering pipeline, stage execution flow, pack properties, and custom uniforms  
**Related Docs**: [PROGRAMS.md](PROGRAMS.md) | [BUFFERS.md](BUFFERS.md) | [DIMENSION.md](DIMENSION.md) | [OPTIMIZATION.md](OPTIMIZATION.md)

---

## Contents

1. [Quick Reference](#quick-reference)
2. [Pipeline Overview](#pipeline-overview)
3. [Stage Breakdown](#stage-breakdown)
4. [Pack-Level Configuration](#pack-level-configuration)
5. [References](#references)

---

## Quick Reference

| Metric | Value | Notes |
|---|---|---|
| Color Targets | 8 | `colortex0`–`colortex7` (`colortex4`/`colortex6` at half-res, `colortex7` at `1 × 1`); see [BUFFERS.md](BUFFERS.md) |
| Rendering Stages | 5 | Shadow → Gbuffers → Deferred → Composite → Final |
| Deferred Programs | 2 | `deferred` (SSAO) and `deferred1` (sky, SSR/SSGI, outlines, fog) |
| Composite Programs | 15 | `composite` (0) and `composite1`–`composite14`; unused passes disable in `shaders.properties` |
| GLSL Version | 3.30 Compatibility | 3.30 Core for `gbuffers_line` only |
| Shadow Resolution Domain | `512`–`8192` | Configurable in shader menu (`shadowMapResolution`) |
| Dimension Folders | 7 | `world0`, `world-1`, `world1`, `world-2`–`world-4`, wildcard `world999`; 59 options each |

---

## Pipeline Overview

Super Duper Vanilla uses a **hybrid forward/deferred** pipeline designed to stay lightweight while supporting Minecraft's entity, particle, and translucent geometry:

```mermaid
graph TD
    A["Minecraft & Mod Geometry"] --> B["Stage 1: Shadow Programs (light POV)"]
    B --> C["Stage 2: Gbuffers (forward direct light + G-buffer)"]
    C --> D["Stage 3: Deferred (SSAO, sky, SSR/SSGI, outlines, fog)"]
    D --> E["Stage 4: Composite 0-14 (forward finish, clouds, volumetrics, AA, bloom, tonemap)"]
    E --> F["Stage 5: Final (retro, CA, sharpen -> screen)"]
```

### Architectural Principles

1. **Performance First**: Minimize texture fetches, buffer bandwidth, and ALU cost; quality is secondary. See [CONTRIBUTION.md](../CONTRIBUTION.md) and [OPTIMIZATION.md](OPTIMIZATION.md).
2. **Hybrid Forward/Deferred**: Gbuffers compute direct lighting, directional sky occlusion, and shadow-map sampling forward while packing normals, albedo, and material/mask data onto the buffer bus for deferred screen-space effects.
3. **Buffer Main Bus & Reuse**: Eight color targets carry data across the frame, with `colortex3` and `colortex4` repurposed mid-frame and `colortex4`/`colortex6` kept at half resolution (`0.5 × 0.5`). See [BUFFERS.md](BUFFERS.md).
4. **Compile-Time Modularity**: Features toggle through preprocessor macros in `shaders/lib/settings.glsl`, and unneeded composite passes are disabled outright in `shaders/shaders.properties`.
5. **World-Aware Compilation**: Each dimension folder (`shaders/world-X/`) wraps the shared `/main/` programs with its own `world.glsl` (59 options), resolved at compile time through `worldResolver.glsl` and linear-space adapters in `lib/dimension/`. Shared code always tests `#if WORLD_X == 1` (never `#ifdef`) and reads only unprefixed `WORLD_*` macros and adapter functions. See [DIMENSION.md](DIMENSION.md).

---

## Stage Breakdown

1. **Shadow Programs**: Ortho-projected light-POV pass with shadow-space distortion (`shdDistort.glsl`) favoring nearby geometry. Writes `shadowtex0` (plus `shadowtex1` and `shadowcolor0` when `SHADOW_COLOR` is enabled). Moved off-screen and discarded when `SHADOW_MAPPING` is off or `WORLD_LIGHT == 0`.
2. **Gbuffers**: Runs in three groups—solid (before deferred), mixed (forward-shaded with mask `0.5`), and translucent/special (before composite). Writes HDR scene (`colortex0`) and G-buffer lanes (`colortex1`–`colortex3`). Applies 8-sample TAA projection jitter when `ANTI_ALIASING == 2`. Covers vanilla geometry plus Distant Horizons, Voxy, Colorwheel, and Physics Mod.
3. **Deferred (`deferred`, `deferred1`)**: `deferred` computes 4-sample SSAO into `colortex2.a` (skipping sky, hand, and normal-less pixels). `deferred1` renders the sky, SSR/SSGI/sky reflections, outlines, 4-tap SSAO blur, and ground/border/darkness fog without re-sampling the shadow map.
4. **Composite (`composite`–`composite14`)**: `composite` (0) finishes forward-shaded geometry (`0 < colortex3.b < 1`) and renders DDA voxel clouds; `composite1`–`composite3` run half-res volumetric lighting with temporal history; `composite4`–`composite7` handle TAA, FXAA, motion blur, and DOF; `composite8`–`composite12` run half-res bloom and lens flare; `composite13` updates 1×1 auto exposure; `composite14` tonemaps and color-grades into `colortex3`.
5. **Final (`final`)**: Reads `colortex3`, applies optional retro filter, chromatic aberration, and sharpening, and writes to the screen. Also holds the pack's buffer format and clear declarations.

See [PROGRAMS.md](PROGRAMS.md) for every program's tier, outputs, and enable conditions, and [BUFFERS.md](BUFFERS.md) for exact read/write lanes.

---

## Pack-Level Configuration

Pack-wide behavior is configured in [`shaders/shaders.properties`](../shaders/shaders.properties).

### Pipeline Properties

| Property | Value | Effect |
|---|---|---|
| `vignette`, `oldLighting`, `underwaterOverlay` | `false` | Disables vanilla post/lighting overlays |
| `separateAo` | `true` | Passes vanilla AO through vertex alpha |
| `rain.depth` | `false` | Rain does not write depth |
| `beacon.beam.depth` | `true` | Beacon beams write depth |
| `shadow.culling`, `frustum.culling`, `occlusion.culling` | `true` | Geometry culling (`occlusion.culling` is Iris-only) |
| `particles.ordering` | `after` | Particles render after deferred (Iris) |
| `separateEntityDraws` | `true` | Entities draw separately (Iris) |
| `sky`, `stars` | `false` | Disables vanilla sky and stars |
| `weather`, `weatherParticles` | `true` | Explicitly enables vanilla weather rendering and rain particles |
| `clouds` | `off` when `CLOUD_TYPE != 0` | Skips vanilla cloud submission when voxel clouds are active |
| `sun`, `moon` | `false` unless `SUN_MOON_TYPE == 2` (`true` otherwise) | Vanilla sun/moon rendered only when selected |
| `dhClouds`, `dhShadow.enabled` | `off`, `false` | Disables Distant Horizons clouds and shadows |
| `shadow.enabled` | `false` when `!defined SHADOW_MAPPING` | Explicitly skips shadow pass when shadow mapping is disabled (left automatic when on so `WORLD_LIGHT == 0` dimensions skip shadows) |
| `shadowTerrain`, `shadowTranslucent` | `true` | Explicitly enables terrain and translucent shadow passes |
| `shadowBlockEntities`, `shadowEntities`, `shadowPlayer` | `true`/`true`/`false` by default; `false`/`false`/`true` when the matching setting is off | Entity and block-entity shadow toggles |
| `blend.*` | Mostly `off` (and `colortex1`–`3` off on translucents) | Avoids unnecessary blending on opaque targets and G-buffer metadata |
| `alphaTest.*` | `off` | Manual alpha testing in shaders with `ALPHA_THRESHOLD` (`0.1`) |

### Custom Uniforms

Computed on the CPU in `shaders.properties` and available to every program:

| Uniform | Meaning |
|---|---|
| `halfViewWidth`, `halfViewHeight` | Half of the view size, floored (integers) |
| `halfPixelWidth`, `halfPixelHeight` | Reciprocal of the half view size |
| `pixelWidth`, `pixelHeight` | Reciprocal of the view size |
| `camPosDelta` | `cameraPosition - previousCameraPosition` |
| `borderFar` | Border fog distance: `far`, or Distant Horizons / Voxy render distance when active and the eye is not in water |
| `vertexFrameTime`, `fragmentFrameTime` | `frameTimeCounter`, or smoothed world time depending on `TIMELAPSE_MODE` |
| `celestialSinX` | Sine of the sun angle (smoothed in timelapse modes) |
| `shdFade` | Shadow fade near twilight: `min(abs(celestialSinX) * 2π, 1)` |
| `dayCycle` | `1 + celestialSinX` (`0` to `2`; below `1` is night) |
| `dayCycleAdjust` | `clamp(dayCycle - 0.5, 0, 1)` |
| `twilightPhase` | Smoothed twilight factor derived from `abs(celestialSinX)` |
| `isPrecipitationRain` | Smoothed rain wetness when in a rainy biome below Y 96 |
| `lightningFlash` | Lightning flash strength (`lightningBoltPosition.w`) |
| `frameMod` | `frameCounter % 8`, TAA jitter index |
| `frameFract` | `frameCounter * 1.61803399`, per-frame noise rotation |
| `eyeSkylight` | Smoothed player sky light (`0` to `1`) |
| `darkEffectFactor` | Combined Blindness and Darkness effect strength |
| `cloudDistantFar` | Cloud render distance (`1024`, shortened in rain) |

Custom textures: `texture.noise = textures/noise.png` is always bound; `textures/clouds.png` is bound to `colortex4` for the `deferred` and `composite` stages when `CLOUD_TYPE != 0`.

---

## References

- **[GLSL 3.30 Specification](https://registry.khronos.org/OpenGL/specs/gl/GLSLangSpec.3.30.pdf)** — Khronos language reference
- **[Iris Docs (`shaders.properties`)](https://shaders.properties/current/reference/overview/)** — Iris pipeline, buffers, uniforms, and properties reference
- **[shaderLABS Wiki](https://shaderlabs.org/wiki/Main_Page)** — Minecraft shader development, coordinate spaces, and LabPBR reference
- **[Colorwheel Docs](https://djefrey.github.io/colorwheel/whatis/flywheel/)** — Flywheel / Colorwheel backend, `colorwheel.properties`, and OIT reference
- **[CONTRIBUTION.md](../CONTRIBUTION.md)** — Formatting and contribution standards
- **[PROGRAMS.md](PROGRAMS.md)** | **[BUFFERS.md](BUFFERS.md)** | **[DIMENSION.md](DIMENSION.md)** | **[LEGACY.md](LEGACY.md)**