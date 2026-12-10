# Shader Programs

**Scope**: Complete catalog of shader programs, shading tiers, composite enable rules, and directory layout  
**Related Docs**: [ARCHITECTURE.md](ARCHITECTURE.md) | [BUFFERS.md](BUFFERS.md) | [FEATURES.md](FEATURES.md) | [DIMENSION.md](DIMENSION.md)

---

## Contents

1. [Program Classification](#program-classification)
2. [Shadow Programs](#shadow-programs)
3. [Gbuffer Programs](#gbuffer-programs)
4. [Deferred Programs](#deferred-programs)
5. [Composite Programs](#composite-programs)
6. [Final Program](#final-program)
7. [Program File Organization](#program-file-organization)
8. [References](#references)

---

## Program Classification

### Shading Tiers

| Tier | Shading approach | Typical characteristics |
|---|---|---|
| **Complex** | Full forward/PBR shading | Shadowing, PBR material response, surface detail, directional sky occlusion, and subsurface scattering |
| **Basic** | Reduced shading | Shadow sampling and lighting without PBR normals/materials |
| **Simple** | Minimal shading | Unlit or lightly lit output with minimal extra work |
| **Disabled** | No visible shading | Moved off-screen (`gl_Position = vec4(-10)`) and discarded in code |

Distant Horizons and Voxy programs use `complexShadingLOD.glsl` (no shadow-map sampling); they are listed under Complex because they carry PBR material data, though their shading is cheaper than vanilla complex passes.

### Provider / Loader Availability

Identifies which loader or mod exposes each program family (OptiFine entries are historical labels preserved from [LEGACY.md](LEGACY.md); SDV is Iris-only since 1.3.7). For loader specs, see [Iris Docs](https://shaders.properties/current/reference/overview/), [Colorwheel Docs](https://djefrey.github.io/colorwheel/whatis/flywheel/), [shaderLABS Wiki](https://shaderlabs.org/wiki/Main_Page), or the [OptiFine shader specification](https://github.com/sp614x/optifine/blob/master/OptiFineDoc/doc/shaders.txt#L447).

| Program family | Provider |
|---|---|
| `shadow`, `shadow_solid`, `shadow_cutout` | Iris; OptiFine (legacy) |
| `shadow_block`, `shadow_entities`, `shadow_water`, `shadow_lightning` | Iris |
| `physics_ocean_shadow`, `physics_ocean` | Physics Mod |
| `dh_terrain`, `dh_generic`, `dh_water` | Distant Horizons |
| `voxy_opaque`, `voxy_translucent` (with `voxy.json`) | Voxy |
| `clrwl_gbuffers`, `clrwl_gbuffers_translucent`, `clrwl_shadow`, `clrwl_shadow_translucent` (with `colorwheel.properties`, `clrwl_shadow_distort.csh`) | Colorwheel (Create, Flywheel) |
| `gbuffers_armor_glint`, `gbuffers_basic`, `gbuffers_beaconbeam`, `gbuffers_damagedblock`, `gbuffers_line`, `gbuffers_skybasic`, `gbuffers_skytextured`, `gbuffers_terrain` | Iris; OptiFine (legacy) |
| `gbuffers_particles`, `gbuffers_lightning` | Iris |
| `gbuffers_entities`, `gbuffers_block`, `gbuffers_hand`, `gbuffers_clouds`, `gbuffers_textured`, `gbuffers_spidereyes`, `gbuffers_water`, `gbuffers_weather` | Iris; OptiFine (legacy) |
| `deferred`, `deferred1`, `composite`–`composite14`, `final` | Iris; OptiFine (legacy) |

Every dimension folder (`world0`, `world-1`, `world1`, `world-2`–`world-4`, `world999`) wraps the same `/main/` programs and differs only through its local `world.glsl`. See [DIMENSION.md](DIMENSION.md).

---

## Shadow Programs

Render geometry from the light's POV into `shadowtex0` (and `shadowtex1` / `shadowcolor0` with `SHADOW_COLOR`). All shadow programs move off-screen and discard when `WORLD_LIGHT == 0` or `SHADOW_MAPPING` is off, and perform manual alpha testing with `ALPHA_THRESHOLD` (`0.1`).

| Program | Input | Blend | Tier | Notes |
|---|---|---|---|---|
| `shadow` | Terrain and unmatched geometry | Off | Complex | Terrain/water animation, curvature, colored shadows, water caustics; removes dragon death beam |
| `shadow_solid` | Solid blocks | Off | Basic | Terrain animation, curvature, alpha test; writes black |
| `shadow_cutout` | Alpha-tested blocks | Off | Basic | Same code as `shadow_solid` |
| `shadow_block` | Block entities | Off | Basic | Curvature, colored shadows |
| `shadow_entities` | Entities | Off | Basic | Curvature, colored shadows |
| `shadow_water` | Water surfaces | Off | Complex | Water animation, caustics, colored shadows |
| `shadow_lightning` | Lightning bolts | Off | Disabled | Always moved off-screen and discarded |
| `physics_ocean_shadow` | Physics Mod ocean | Off | Complex | Ocean displacement, caustics, colored shadows |
| `clrwl_shadow`, `clrwl_shadow_translucent` | Colorwheel / Flywheel geometry | Off / Transparent | Basic | `clrwl_shadow` mirrors `shadow_solid` (black output); `clrwl_shadow_translucent` mirrors `shadow_water` colored shadows with OIT `vec4` output |

**Shadow configuration**: `shadowMapResolution` spans `512`–`8192` (default `1024`), `shadowDistance` spans `32`–`1024` (default `128`), entity shadows use half distance (`entityShadowDistanceMul = 0.5`), and shadow coordinates are warped via `shdDistort.glsl`. When `SHADOW_COLOR` is enabled, fully opaque pixels write black to prevent color leaking in filtered shadows, non-water translucents write albedo, and water writes caustic-modulated albedo.

---

## Gbuffer Programs

Render scene geometry while performing forward lighting and writing G-buffer lanes (see [BUFFERS.md](BUFFERS.md#gbuffer-output-sets) for exact `RENDERTARGETS`). All gbuffers disable hardware alpha test and discard manually with `ALPHA_THRESHOLD`.

### Complex Shading Programs (Full / LOD PBR)

| Program | Input | Blend | PBR | Key features |
|---|---|---|---|---|
| `gbuffers_terrain` | Terrain mesh | Off | Full | TAA jitter, wave animation, lava and sculk noise, POM, curvature; Dimensional Doors fabric blocks use unshaded path |
| `gbuffers_entities` | Entity meshes | Transparent | Full | Material shading, SSS, entity tint, nametag alpha, inline glint (`IRIS_INLINE_GLINT`), curvature (no TAA jitter) |
| `gbuffers_hand` | Player hand | Transparent | Full | TAA jitter, POM and material shading, inline glint (`IRIS_INLINE_GLINT`) (no curvature) |
| `gbuffers_block` | Block entities | Transparent | Full | TAA jitter, material/emission data, procedural End portal and Dimensional Doors portal, curvature |
| `gbuffers_water` | Water surface | Transparent | Full | TAA jitter, depth absorption, foam, water noise/normals, Nether portal edge, curvature |
| `physics_ocean` | Physics Mod ocean | Transparent | Full | Ocean displacement, foam, water absorption |
| `dh_terrain` | Distant Horizons terrain | Off | Simplified | Optional DH textures (`DISTANT_HORIZONS_TEXTURES`) or noise-varied albedo, lava, illuminated blocks, leaves and snow SSS, LOD shading |
| `dh_water` | Distant Horizons water | Transparent | Simplified | Water normals, absorption, foam, overdraw discard, LOD shading |
| `voxy_opaque` | Voxy terrain | Off | Simplified | Material IDs from `customId`, lava, foliage SSS, overdraw discard, LOD shading |
| `voxy_translucent` | Voxy water | Transparent | Simplified | Water normals, absorption, foam, overdraw discard, LOD shading |
| `clrwl_gbuffers` | Colorwheel opaque geometry | Off | Full | Block-entity style shading with albedo, AO, cutout, and overlay from `clrwl_computeFragment` |
| `clrwl_gbuffers_translucent` | Colorwheel translucent geometry | Transparent | Full | Order-independent transparency; only scene color blends, metadata targets use `frontmost` |

### Basic Shading Programs

| Program | Input | Blend | Features |
|---|---|---|---|
| `gbuffers_basic` | Basic geometry | Off | `basicShadingForward` with shadow mapping, cave light-leak guard, TAA jitter, hand bobbing, curvature |
| `gbuffers_line` | Debug lines | Off | Vertex color with line thickness expansion; **GLSL 3.30 Core** |
| `gbuffers_particles` | Particles | Transparent | `basicShadingForward` with shadow mapping, emissive particle detection, TAA jitter, curvature |
| `gbuffers_textured` | Textured objects | Transparent | Unlit albedo scaled by `EMISSIVE_INTENSITY`, TAA jitter, curvature |
| `dh_generic` | Distant Horizons objects | Off | Unlit vertex color scaled by `EMISSIVE_INTENSITY` |

### Simple / Minimal Programs

| Program | Input | Blend | Features |
|---|---|---|---|
| `gbuffers_damagedblock` | Block damage overlay | Default | Texture output only |
| `gbuffers_armor_glint` | Enchantment glint | Additive | Squared glint pattern, hand bobbing/TAA jitter, curvature |
| `gbuffers_beaconbeam` | Beacon beam | Default | Emissive beam color, TAA jitter, curvature |
| `gbuffers_spidereyes` | Spider eyes / glowing eyes | Additive | Linearized texture × vertex color and alpha, depth bias, hand bobbing/TAA jitter, curvature |
| `gbuffers_clouds` | Vanilla clouds | Off | Active only when `WORLD_CLOUDS == 1` and `CLOUD_TYPE == 0`; gradient shading |
| `gbuffers_weather` | Rain and snow | Default | Sky/lightmap diffuse, wave animation; discarded when `WORLD_WEATHER == 0` |
| `gbuffers_lightning` | Lightning | Additive | Near-achromatic vertex color gets lightning bolt tint; other colors use linearized `vertexColor * EMISSIVE_INTENSITY`; curvature |
| `gbuffers_skytextured` | Skybox, sun, moon | Additive | Vanilla sun/moon only when `SUN_MOON_TYPE == 2` (with light, celestial, and day cycle on); skybox brightness |
| `gbuffers_skybasic` | Basic sky | Off | Disabled (moved off-screen, discards) |

### Gbuffer Execution Groups

```text
1. BEFORE DEFERRED (solid; shading mask 0 or no material write)
   ├─ gbuffers_terrain, clrwl_gbuffers, dh_terrain, dh_generic, voxy_opaque
   └─ gbuffers_basic, gbuffers_line (3.3 Core), gbuffers_skytextured, gbuffers_skybasic (disabled),
      gbuffers_damagedblock, gbuffers_armor_glint, gbuffers_beaconbeam

2. MIXED (forward-shaded; shading mask 0.5, finished in composite)
   └─ gbuffers_entities, gbuffers_block, gbuffers_hand, gbuffers_particles (particles.ordering = after)

3. BEFORE COMPOSITE (translucent and special)
   ├─ gbuffers_water, clrwl_gbuffers_translucent, dh_water, voxy_translucent, physics_ocean
   └─ gbuffers_textured, gbuffers_clouds, gbuffers_weather, gbuffers_lightning, gbuffers_spidereyes
```

---

## Deferred Programs

Direct lighting is already computed forward in gbuffers, so deferred programs focus on screen-space effects without sampling the shadow map:

| Program | Output | Role |
|---|---|---|
| `deferred` | `colortex2` | 4-sample SSAO into `colortex2.a` (default `0.25`); skips sky, hand (`depth <= 0.56`), and zero-normal pixels. Copies albedo when `SSAO` is off |
| `deferred1` | `colortex0` | Renders sky for `depth == 1` (using DH/Voxy depth when active); otherwise applies SSR/SSGI/sky reflections (`complexShadingDeferred`), outlines, 4-tap SSAO box blur, and ground/border/darkness fog |

---

## Composite Programs

Fifteen ordered passes (`composite` through `composite14`). Unused passes are disabled per dimension in [`shaders/shaders.properties`](../shaders/shaders.properties); exact buffer reads/writes are mapped in [BUFFERS.md](BUFFERS.md#main-bus-overview).

| Program | Enabled when | Role & notes |
|---|---|---|
| `composite` (0) | Always | Applies reflections and fog where `0 < colortex3.b < 1`, draws DDA voxel clouds (`CLOUD_TYPE != 0`, `WORLD_CLOUDS == 1`, `WORLD_LIGHT == 1`), and applies darkness pulsing |
| `composite1` | Always | Half-res volumetric ray march (up to 8 shadow steps) into `colortex4`; falls back to a height-faded value when `VOLUMETRIC_LIGHTING` or `SHADOW_MAPPING` is off; returns early if strength is `0` or eye is in lava |
| `composite2` | `VOLUMETRIC_LIGHTING` && `SHADOW_MAPPING` | Half-res volumetric temporal accumulation (`0.1` current, `0.9` neighborhood-clamped history in `colortex6`) |
| `composite3` | Always | Nearest-upsamples `colortex4`, multiplies by directional light and fog density (or squared skylight / underwater `toLinear(fogColor)` when volumetrics or shadows are off), adds to `colortex0`, and clamps to `>= 0` |
| `composite4` | `ANTI_ALIASING >= 2` \|\| (`PREVIOUS_FRAME` && (`SSR` \|\| `SSGI`)) | Runs TAA (mode `3` runs without projection jitter) and stores previous-frame scene color in `colortex5` |
| `composite5` | `ANTI_ALIASING == 1 \|\| 3` | FXAA on the HDR scene |
| `composite6` | `MOTION_BLUR` | Motion blur (skips player hand `depth <= 0.56`) |
| `composite7` | `DOF` | Depth of field (16 mip-level taps from `colortex0` using `depthtex1`) |
| `composite8` | `BLOOM` | Packs 5 bloom tiles from `colortex0` mip levels 1–5 into half-res `colortex4` |
| `composite9`–`10` | `BLOOM` | Separable 9-tap Gaussian blur (5 linear taps per axis: horizontal, then vertical) on `colortex4`, skipping empty tile space |
| `composite11` | `LENS_FLARE` \|\| `BLOOM` | Tent-filter upsample of the 5 bloom tiles plus arithmetic lens flare (vertex stage checks depth visibility) |
| `composite12` | `LENS_FLARE` \|\| `BLOOM` | Luminance-weighted blend of `colortex4` into `colortex0` scaled by `BLOOM_STRENGTH` |
| `composite13` | `AUTO_EXPOSURE` | Single-texel (`1 × 1`) pass sampling `colortex0` at LOD 8 and smoothing exposure into `colortex7` |
| `composite14` | Always | Applies auto exposure (clamped by `MINIMUM_EXPOSURE`), vignette, tint & `EXPOSURE`, Reinhard-Jodie extended tonemap, sRGB conversion, contrast, saturation, and IGN dithering into `colortex3` |

---

## Final Program

`final` reads `colortex3`, applies optional retro filter, chromatic aberration, and sharpening (only when `ANTI_ALIASING != 0`), and writes to the screen. Its fragment header also declares the pack's buffer formats and clear flags.

---

## Program File Organization

```text
shaders/
├── block.properties            # Block IDs and translucent layer overrides
├── clrwl_shadow_distort.csh    # Colorwheel shadow distortion helper
├── colorwheel.properties       # Colorwheel / Flywheel OIT and shadow configuration
├── dimension.properties        # Dimension-to-world-folder mapping
├── entity.properties           # Entity IDs
├── realtime.properties         # Placeholder for future realtime uniforms
├── shaders.properties          # Menu, profiles, program enables, buffer sizes, uniforms
├── lang/                       # Language files (en_US.lang is the main file)
├── lib/                        # Shared GLSL libraries
│   ├── antialiasing/           # FXAA and TAA
│   ├── atmospherics/           # Sky and fog
│   ├── dimension/              # World resolver and sky, light, fog, and star adapters
│   ├── lighting/               # Shadows, GGX, SSAO, forward/deferred/basic shading
│   ├── modded/                 # Mod shared code (Distant Horizons + Voxy, Physics Mod)
│   ├── PBR/                    # Integrated PBR, LabPBR, environment PBR
│   ├── post/                   # Tonemap, lens flare, outlines, motion blur
│   ├── rayTracing/             # Ray tracer, volumetric light, voxel clouds
│   ├── surface/                # Water and lava noise
│   ├── utility/                # Common math, projection, noise, TAA jitter
│   ├── vertex/                 # Terrain, water, and weather animation
│   └── settings.glsl           # Shared settings
├── main/                       # Shared program implementations (.glsl)
│   ├── gbuffers/               # Vanilla geometry programs
│   ├── modded/                 # Colorwheel, Distant Horizons, Voxy, and Physics Mod programs
│   ├── shadow/                 # Shadow programs
│   ├── composite.glsl          # Composite 0 ... composite14.glsl
│   ├── deferred.glsl           # Deferred 0 and deferred1.glsl
│   └── final.glsl              # Final output + buffer format/clear declarations
├── textures/                   # Noise and cloud textures
└── world0/ world-1/ world1/ world-2/ world-3/ world-4/ world999/
    ├── *.fsh / *.vsh           # Loader-facing wrappers
    └── world.glsl              # Per-dimension settings (59 options)
```

---

## References

- **[ARCHITECTURE.md](ARCHITECTURE.md)** | **[BUFFERS.md](BUFFERS.md)** | **[FEATURES.md](FEATURES.md)** | **[DIMENSION.md](DIMENSION.md)** | **[LEGACY.md](LEGACY.md)**
- **[Iris Docs (`shaders.properties`)](https://shaders.properties/current/reference/overview/)** — Iris pipeline, uniforms, buffers, and properties reference
- **[Colorwheel Docs](https://djefrey.github.io/colorwheel/whatis/flywheel/)** — Flywheel / Colorwheel integration and OIT specification
- **[shaderLABS Wiki](https://shaderlabs.org/wiki/Main_Page)** — Minecraft shader development & LabPBR reference