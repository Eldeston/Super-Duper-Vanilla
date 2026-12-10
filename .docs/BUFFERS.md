# Buffer Main Bus

**Scope**: Render targets, main bus data flow, shading mask, and buffer rules  
**Related Docs**: [ARCHITECTURE.md](ARCHITECTURE.md) | [PROGRAMS.md](PROGRAMS.md) | [OPTIMIZATION.md](OPTIMIZATION.md)

---

## Contents

1. [Overview](#overview)
2. [Main Bus Overview](#main-bus-overview)
3. [Lane Specifications](#lane-specifications)
4. [The Shading Mask (`colortex3`, blue channel)](#the-shading-mask-colortex3-blue-channel)
5. [Gbuffer Output Sets](#gbuffer-output-sets)
6. [SDV Side Attachments](#sdv-side-attachments)
7. [Lane Rules](#lane-rules)

---

## Overview

SDV treats its **eight color targets** (`colortex0` to `colortex7`) as a **main bus**: parallel lanes carry frame data down the pipeline while shader passes act as **stations** that pull inputs from specific lanes and push results back onto target lanes.

Target formats and clear flags are declared in [`shaders/main/final.glsl`](../shaders/main/final.glsl); target sizes and texture bindings live in [`shaders/shaders.properties`](../shaders/shaders.properties). Optional passes run only when enabled in `shaders.properties` (see [PROGRAMS.md](PROGRAMS.md#composite-programs)).

---

## Main Bus Overview

![Color-Target Main Bus](assets/buffer-main-bus.svg)

Execution flows left to right along the eight parallel color lanes; each station pulls inputs down off the bus (`↓`) and pushes outputs back up onto target lanes (`↑`). Dashed station borders mark optional passes disabled in `shaders.properties` when their feature is off.

---

## Lane Specifications

| Lane | Format | Payload and lifecycle | Size | Clear |
|---|---|---|---|---|
| `colortex0` | `R11F_G11F_B10F` | HDR scene color through shading and post-processing | Full | `(0, 0, 0, 1)` |
| `colortex1` | `RGB16_SNORM` | Surface normals (`0, 0, 0` means no normal; skipped by SSAO and outlines) | Full | `(0, 0, 0, 1)` |
| `colortex2` | `RGBA8` | Albedo in RGB; SSAO in alpha after `deferred` | Full | No |
| `colortex3` | `RGB8` | Metallic (R), smoothness (G), shading mask (B); reused by `composite14` for post color | Full | Default |
| `colortex4` | `R11F_G11F_B10F` | `textures/clouds.png` in deferred/`composite`, then half-res volumetrics, then bloom | `0.5 × 0.5` | No |
| `colortex5` | `R11F_G11F_B10F` | Previous-frame scene color for TAA, SSR, and SSGI | Full | No |
| `colortex6` | `RGB8` | Half-resolution volumetric history | `0.5 × 0.5` | No |
| `colortex7` | `R16F` | Auto exposure state, read from texel `(0, 0)` | `1 × 1` | No |

`shadowcolor0` is `RGB8` and is not cleared. Keep the clears on `colortex0` and `colortex1`—the source notes they prevent sky silhouette artifacts and beacon SSAO artifacts.

---

## The Shading Mask (`colortex3`, blue channel)

Gbuffers programs write a mask in `colortex3.b` so later stages know which pass finishes shading each pixel:

| Value | Meaning | Written by |
|---|---|---|
| `0` | Opaque geometry finished in `deferred1` | `gbuffers_terrain`, `gbuffers_basic`, `clrwl_gbuffers`, `dh_terrain`, `voxy_opaque`, and untouched sky pixels (default clear) |
| `0.5` | Forward-shaded geometry finished in `composite` | `gbuffers_water`, `gbuffers_block`, `gbuffers_entities`, `gbuffers_hand`, `gbuffers_particles`, `gbuffers_textured`, `clrwl_gbuffers_translucent`, `dh_water`, `voxy_translucent`, `physics_ocean` |

`composite` applies reflections and fog only where `0 < colortex3.b < 1`.

---

## Gbuffer Output Sets

Declared via `/* RENDERTARGETS: ... */` in each geometry program:

| Targets written | Programs |
|---|---|
| `0, 1, 2, 3` (scene, normal, albedo, material) | `gbuffers_terrain`, `gbuffers_block`, `gbuffers_entities`, `gbuffers_hand`, `gbuffers_water`, `clrwl_gbuffers`, `clrwl_gbuffers_translucent`, `physics_ocean`, `dh_terrain`, `dh_water`, `voxy_opaque`, `voxy_translucent` |
| `0, 3` (scene, material) | `gbuffers_basic`, `gbuffers_particles`, `gbuffers_textured` |
| `0` (scene only) | `gbuffers_clouds`, `gbuffers_skytextured`, `gbuffers_weather`, `gbuffers_line`, `gbuffers_armor_glint`, `gbuffers_beaconbeam`, `gbuffers_spidereyes`, `gbuffers_damagedblock`, `gbuffers_lightning`, `dh_generic` |

---

## SDV Side Attachments

Standard Iris depth and shadow textures (`depthtex0`, `depthtex1`, `shadowtex0`, `shadowtex1`) follow the [Iris Docs](https://shaders.properties/current/reference/overview/) specification. SDV-specific attachment usage:

| Attachment | Role in SDV |
|---|---|
| `shadowcolor0` | Colored translucent shadow albedo and underwater caustics when `SHADOW_COLOR` is enabled; sampled by forward gbuffers and `composite1` |
| `depthtex0` | Sampled by `gbuffers_block` (End/Dimdoors portal depth), `deferred`, `deferred1`, `composite`, `composite1`–`composite4`, `composite6`, and `composite11` (vertex-stage lens flare visibility) |
| `depthtex1` | Sampled by `gbuffers_water` and `physics_ocean` (water depth/absorption/foam) and `composite7` (DOF) |
| `dhDepthTex0`, `dhDepthTex1` | Distant Horizons LOD depth, substituted where vanilla depth equals `1` in `deferred1`, `composite`, `composite1`, `composite3`, `composite11`, and `dh_water` |
| `vxDepthTexOpaque`, `vxDepthTexTrans` | Voxy LOD depth, used in the same passes plus `voxy_translucent` |

Direct lighting and shadow-map sampling run forward in gbuffers (and `composite1` for volumetrics); `deferred` and `deferred1` never sample the shadow map.

---

## Lane Rules

- **Intentional reuse**: Iris caps shaders at 16 color targets, so `colortex4` (cloud map → volumetrics → bloom) and `colortex3` (material/mask → final post color) are deliberately repurposed once earlier consumers finish.
- **Mipmap declarations**: `colortex0MipmapEnabled = true` is declared in `composite5`, `composite7` (DOF), and `composite8` (bloom), which also supplies the mip chain sampled at LOD 8 by `composite13` (auto exposure). `colortex4MipmapEnabled = true` is declared only in `composite9` and `composite10`.
- **Never resize `colortex0`**: Applying `size.buffer` to `colortex0` broke three-quarters of the depth texture on macOS, so `colortex0` must stay full-resolution while half-res work lives on `colortex4` and `colortex6`.
- **`colortex5` lifetime**: Written by `composite4` only when `ANTI_ALIASING >= 2` or `PREVIOUS_FRAME` is enabled with `SSR`/`SSGI`. Because it sits after volumetrics and TAA but before FXAA, motion blur, DOF, bloom, and tonemapping, previous-frame reflections include volumetrics without post-processing artifacts.
- **`colortex6` and `colortex7`**: `colortex6` (`RGB8`, quantized to 8 bits) is written only when `VOLUMETRIC_LIGHTING`, `SHADOW_MAPPING`, and `WORLD_LIGHT == 1` are active. `colortex7` (`1 × 1`) is written only when `AUTO_EXPOSURE` is enabled.
- **Cloud map binding**: When `CLOUD_TYPE != 0`, `shaders.properties` binds `textures/clouds.png` to `colortex4` for the `deferred` and `composite` stages (`texture.deferred.colortex4`, `texture.composite.colortex4`) for `voxelClouds.glsl`. Later composite passes safely overwrite `colortex4`.