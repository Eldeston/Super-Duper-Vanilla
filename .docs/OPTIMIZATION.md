# Optimization Guide

**Scope**: Performance profiling, pipeline-level savings, GLSL optimization patterns, and per-effect cost scaling  
**Related Docs**: [ARCHITECTURE.md](ARCHITECTURE.md) | [BUFFERS.md](BUFFERS.md) | [PROGRAMS.md](PROGRAMS.md) | [CONTRIBUTION.md](../CONTRIBUTION.md)

---

## Contents

1. [Profiling](#profiling)
2. [Pipeline-Level Optimization](#pipeline-level-optimization)
3. [GLSL Optimization Techniques](#glsl-optimization-techniques)
4. [Cost Map](#cost-map)
5. [Contributor Checklist](#contributor-checklist)

---

## Profiling

For buffer inspection and GPU pass timings, use [GFX Debuggers](https://modrinth.com/mod/gfx-debuggers) with [NVIDIA Nsight Graphics](https://developer.nvidia.com/nsight-graphics) or [RenderDoc](https://renderdoc.org/). This guide describes what each effect scales with rather than fixed FPS numbers, because actual frame times vary by GPU, driver, resolution, and scene.

When benchmarking a change:
1. Lock scene location, view direction, time of day, weather, render distance, resolution, and profile.
2. Wait for shader compilation and chunk loading to settle before taking a baseline capture.
3. Change one setting or code path at a time and re-capture under the same conditions.
4. Inspect four metrics per pass: target resolution, texture fetches per pixel, loop iterations, and buffer reads/writes.
5. Record GPU/driver, resolution (`MC_RENDER_QUALITY`), profile/setting, scene, profiler counter, and baseline vs. new pass time together.

---

## Pipeline-Level Optimization

Many costs are decided before shader code runs, through buffer declarations in [`final.glsl`](../shaders/main/final.glsl) and properties in [`shaders.properties`](../shaders/shaders.properties).

### Buffers & Nominal Footprint

| Target | Format | Nominal B/px | Size |
|---|---|---:|---|
| `colortex0` | `R11F_G11F_B10F` | 4 | Full |
| `colortex1` | `RGB16_SNORM` | 6 | Full |
| `colortex2` | `RGBA8` | 4 | Full |
| `colortex3` | `RGB8` | 3 | Full |
| `colortex4` | `R11F_G11F_B10F` | 4 | Half × half |
| `colortex5` | `R11F_G11F_B10F` | 4 | Full |
| `colortex6` | `RGB8` | 3 | Half × half |
| `colortex7` | `R16F` | 2 | `1 × 1` |

* **Nominal VRAM**: ~22.75 bytes per full-res pixel (`4 + 6 + 4 + 3 + 4` full-size + `(4 + 3) × 0.25` half-size), or ~45 MiB at 1080p before depth textures, mip chains, driver 3-channel padding, and shadow maps.
* **Use the smallest sufficient format**: HDR scene and history use 32-bit `R11F_G11F_B10F` instead of 64-bit `RGBA16F`; material/mask fits in `RGB8`.
* **Half-res & 1×1 targets (halving buffers)**: `size.buffer.colortex4 = 0.5 0.5` and `size.buffer.colortex6 = 0.5 0.5` cut volumetric marching (`composite1`), volumetric temporal accumulation (`composite2`), bloom tiling/blurring (`composite8`–`composite10`), and bloom combine + lens flare (`composite11`) to 1/4 pixel count, using CPU-precomputed `halfViewWidth`/`halfViewHeight` and `halfPixelWidth`/`halfPixelHeight` and upsampling once back to full-res (`composite3`, `composite12`). `colortex4` is also aliased across three non-overlapping stages (cloud map → volumetrics → bloom/lens flare), with `texture.*.colortex4` guarded by `#if CLOUD_TYPE != 0`. Auto exposure runs on a single `1 × 1` texel (`colortex7`). **Never resize `colortex0`** (breaks depth on macOS; see [BUFFERS.md](BUFFERS.md#lane-rules)).
* **Skip unnecessary clears & declare active clears explicitly**: `shadowcolor0`, `colortex2`, `colortex4`–`colortex7` disable clears (`*Clear = false`). Keep explicit `true` clears + `(0, 0, 0, 1)` clear colors on `colortex0`, `colortex1`, and `colortex3` to avoid sky silhouette, beacon SSAO, and shading-mask artifacts.
* **Declare mipmaps only where sampled above LOD 0**: `colortex0MipmapEnabled = true` is declared only in `composite7` (DOF), `composite8` (bloom), and `composite13` (auto exposure, LOD 8); LOD-0 passes (`composite5`, `composite9`, `composite10`) explicitly declare `*MipmapEnabled = false` instead of assuming loader defaults.

### Pack Properties & Program Disabling

Pack properties in [`shaders.properties`](../shaders/shaders.properties) (full table in [ARCHITECTURE.md](ARCHITECTURE.md#pipeline-properties)) eliminate fixed-function overhead: hardware culling (`shadow.culling`, `frustum.culling`, `occlusion.culling`), disabling blending on opaque targets and translucent metadata lanes (`blend.<program>.colortex1`/`2`/`3 = off`), disabling hardware alpha testing in favor of manual `ALPHA_THRESHOLD`, and turning off unused vanilla/DH geometry (`sky`, `stars`, `sun`, `moon`, `dhClouds`, `dhShadow.enabled`).

* **Disable unused composite passes in `shaders.properties`** across every dimension folder (e.g., `program.world0/composite6.enabled = MOTION_BLUR`). A disabled composite has zero buffer or GPU cost; prefer it over an early `return`.
* **Never disable gbuffers or deferred programs in `shaders.properties`**: doing so falls back to vanilla rendering and corrupts G-buffer lanes. Instead, disable unused geometry passes in code:
  ```glsl
  // Vertex:                          // Fragment:
  void main(){ gl_Position = vec4(-10); }   void main(){ discard; return; }
  ```
  Used by `shadow_lightning` and `gbuffers_skybasic` (always), shadow programs when `SHADOW_MAPPING` is off or `WORLD_LIGHT == 0`, `gbuffers_clouds` unless `WORLD_CLOUDS == 1 && CLOUD_TYPE == 0`, and `gbuffers_weather` when `WORLD_WEATHER == 0`.
* **Guard uniforms, attributes, varyings, and uniform-declaring includes to improve load times**: Even if the GPU driver's GLSL linker dead-strips unused uniforms, Iris/OptiFine still parse, patch, reflect, and wire up declared uniforms and samplers across every program and dimension folder at pack load (and some uniforms trigger extra CPU-side tracking or buffer setup). Wrap every optional `uniform`, `attribute`, `in`/`out`, uniform-declaring `#include` (such as `noiseSample.glsl`), and `voxy.json` uniform/sampler tightly behind `#if`/`#ifdef` feature and dimension guards.
* **Move frame-invariant math to CPU custom uniforms**: [`shaders.properties`](../shaders/shaders.properties) computes per-frame reciprocals (`pixelWidth`, `pixelHeight`, `halfPixelWidth`, `halfPixelHeight`), `frameMod = frameCounter % 8`, `camPosDelta`, `shdFade`, `dayCycle`, `twilightPhase`, `darkEffectFactor`, and `cloudDistantFar` once per frame on the CPU rather than repeating them in shaders.
* **Compile out unused dimension features**: Gate dimension-specific code with `#if WORLD_X == 1` (never `#ifdef`) so dimensions without clouds, weather, light, or day cycle pay zero runtime cost. See [DIMENSION.md](DIMENSION.md).

### Quality Settings That Scale Workload

| Setting | Workload impact |
|---|---|
| `shadowMapResolution` (`512`–`8192`) | Shadow fill rate and VRAM scale with resolution squared across all active shadow attachments |
| `shadowDistance` (`32`–`1024`) | Controls geometry drawn into the shadow pass and texel density (`entityShadowDistanceMul = 0.5`) |
| `SHADOW_COLOR`, `UNDERWATER_CAUSTICS` | Adds `shadowcolor0` writes, `shadowtex1` attachment, extra shadow fetches, and water caustic noise |
| `SHADOW_FILTER` | Adds dithered shadow taps per shaded fragment (1 with TAA, 2 without, 4 for SSS) |
| `ENTITY_SHADOWS`, `BLOCK_ENTITY_SHADOWS` | Toggles entity / block-entity / Colorwheel shadow passes |
| `RAYTRACER_STEPS`, `RAYTRACER_BISTEPS` | Upper bound on SSR/SSGI march and binary refinement steps |
| `PREVIOUS_FRAME`, `ANTI_ALIASING` | Controls `composite4`/`composite5` execution and TAA jitter |
| `VOLUMETRIC_LIGHTING`, `SHADOW_MAPPING` | Controls volumetric shadow marching and `composite2` temporal pass |
| `CLOUD_TYPE`, `DOUBLE_LAYERED_CLOUDS` | Full-res DDA voxel cloud trace, once per active layer |
| `PARALLAX_STEPS`, `PARALLAX_SHADOW_STEPS` | Upper bound on LabPBR POM and self-shadowing loops |
| `NORMAL_GENERATION` | Adds 3 extra albedo fetches per fragment in iPBR |
| `BLOOM`, `DOF`, `MOTION_BLUR` | Enables `composite8`–`composite12`, `composite7`, and `composite6` respectively |

---

## GLSL Optimization Techniques

### ALU & Compile-Time Folding
Shared helpers live in [`shaders/lib/utility/common.glsl`](../shaders/lib/utility/common.glsl):
* **Small integer powers & normalization**: Use `squared()`, `cubed()`, `lengthSquared()`, and `fastNormalize()` (`inversesqrt`) instead of `pow()` / `length()`. Reuse already-computed powers (e.g., `cubed(cubed(skyLightSquared))` reaches \(y^{18}\) in 4 multiplies instead of 5).
* **Shared `inversesqrt` for distance + direction**: When both `length(v)` and `normalize(v)` are needed (e.g., `deferred1`, `composite`, `composite1`, `composite3`), compute `dotV = lengthSquared(v)`, `invLen = inversesqrt(dotV)`, `dist = dotV * invLen`, and `dir = v * invLen` to pay for one `inversesqrt` instead of two square roots.
* **Polynomial & sigmoid approximations**: `toLinear()`/`toSRGB()` replace `pow(x, 2.2)` with polynomials that constant-fold on macro inputs (including all dimension adapter endpoints); `fastSqrt(x)` computes `x * (2.0 - x)` on `[0, 1]`; `smoothMin`/`smoothMax` use `d / (1.0 + exp2(±C * b * d)) + y` instead of `tanh` (also used in `shdDistort.glsl` instead of `length()` or nested `sqrt`).
* **Precomputed reciprocals & `const`**: Multiply by reciprocals folded into `const` values (see the precalculated constants block at the bottom of `settings.glsl`).
* **Power-of-two bitmask wrapping**: Index the 256×256 noise and cloud maps with `& 255` instead of `mod`/`fract`.

### Matrix Optimizations (Projection & Rotation)
Do **not** assume the GPU or GLSL compiler simplifies `mat4 * vec4`: runtime `uniform mat4` matrices are opaque at compile time, so the compiler cannot prove they are diagonal/sparse, affine, or orthonormal. Exploit known matrix structure explicitly:
* **Sparse perspective & orthographic projection**: Replace `gl_ProjectionMatrix * vec4(viewPos, 1.0)` (16 muls + 12 adds) with diagonal scaling and one add (3 muls + 1 add):
  ```glsl
  gl_Position.xyz = getMatScale(mat3(gl_ProjectionMatrix)) * vertexViewPos;
  gl_Position.z += gl_ProjectionMatrix[3].z;
  gl_Position.w = -vertexViewPos.z; // Perspective (use 1.0 for orthographic shadow passes)
  ```
  [`projectionFunctions.glsl`](../shaders/lib/utility/projectionFunctions.glsl) applies the same sparse extraction (`[0].x`, `[1].y`, `[2].z`, `[3].z`, `[2].w`, `[3].w`) and algebraically folds `* 2.0 - 1.0` / `* 0.5 + 0.5` across `getViewPos`, `getViewDepth`, `getScreenPos`, `getScreenCoord`, and `getScreenDepth`.
* **Affine `mat4` split**: Use `mat3(M) * v + M[3].xyz` instead of `(M * vec4(v, 1.0)).xyz` when the bottom row is `(0, 0, 0, 1)` (e.g., `gl_ModelViewMatrix`, `gbufferModelViewInverse`, `gbufferPreviousModelView`, `shadowModelViewInverse`).
* **Orthonormal transpose-as-inverse**: For pure rotation matrices ($R^{-1} = R^T$), right-multiply a vector by the inverse's upper-left `mat3` (`(pos - M_inv[3].xyz) * mat3(M_inv)`) instead of calling `inverse()` or declaring a separate forward `uniform mat4` (`gbufferModelView` / `shadowModelView`).
* **Zero-ALU basis-vector extraction**: Read rows/columns directly rather than multiplying by a cardinal axis (e.g., `vec3(shadowModelView[0].z, shadowModelView[1].z, shadowModelView[2].z)` instead of `vec3(0, 0, 1) * mat3(shadowModelView)` in `complexShadingForward.glsl`, `complexShadingLOD.glsl`, and `composite11.glsl`).

### Sampling & Caching
* **`texelFetch` when unfiltered**: Skips sampler filtering/wrapping math (used across composite passes).
* **`textureLod(..., 0)` / hoisted `textureGrad`**: Avoids implicit mip derivatives when mips aren't needed; `integratedPBR.glsl` and `labPBR.glsl` hoist `dFdx`/`dFdy` once per fragment.
* **Hardware bilinear filtering**: The 9-tap separable Gaussian bloom blur in `composite9`/`10` covers 9 taps with 5 linear fetches.
* **Mip levels as free blur**: Bloom (`composite8`) and DOF (`composite7`) sample pre-filtered `colortex0` mip levels instead of large multi-tap kernels.
* **Reuse already-fetched samples**: `rayTracer.glsl` binary refinement reuses the last march step's depth/intersection and exits early on the final step; `getRng2` mirrors noise coordinates for decorrelated pairs.
* **Right shadow sampler**: Forward gbuffers use hardware-compared `sampler2DShadow` (`shadowHardwareFiltering = true`), while `composite1` uses raw `texelFetch` (`shdSampleTexel.glsl`) for point-sampled volumetrics.
* **Centralize driver workarounds**: `getDepth()` in `common.glsl` handles the `MC_GL_RENDERER_RADEON` zero-depth workaround once instead of scattering checks across programs.

### Loops, Early Exits & Branchless Code
* **Always pair `discard;` with `return;`**: In GLSL, `discard;` marks the fragment as discarded (demoting it to a helper invocation so 2×2 quad derivatives stay defined) and does **not** guarantee stopping execution of the rest of the shader. Follow it immediately with `return;` (`if(cond){ discard; return; }`) to exit control flow early; inside helper functions like `getPBR()`, returning immediately lets the caller also exit `main()`. Place discard checks before expensive matrix transforms or shading whenever possible.
* **Hoist loop-invariant math**: `volumetricLight.glsl` precomputes shadow start/step vectors outside the loop; `SSAO.glsl` swizzles one noise read into 4 offsets instead of looping `fract`.
* **Bounded `uint` loops**: Use `uint` counters with fixed or capped upper bounds (e.g., voxel clouds cap at `100u` steps).
* **Early exits**: Skip sky, hand (`depth <= 0.56`), zero normals, back-facing non-SSS fragments (`if(!isShadow && !isSubSurface) return vec3(0);`), empty bloom tile regions, and LOD fragments already covered by vanilla chunks (`if(far > vertexViewDist){ discard; return; }`).
* **Temporal amortization**: Use fewer samples when TAA covers noise (e.g., 1 shadow filter tap with `ANTI_ALIASING >= 2` vs. 2 without).
* **Coherent branches & arithmetic select**: Branch on primitive-uniform `flat` varyings (like `blockId` in `integratedPBR.glsl`) and compile-time `#if`s; use arithmetic selects for per-pixel values (e.g., `(1.0 + float(material.emissive == 0.0) * 0.25)` and `uvec2(equal(nextDist, vec2(closestDist)))` in `voxelClouds.glsl`).

### Voxelization & DDA Optimizations
* **Analytical bounding & empty-space skipping**: [`voxelClouds.glsl`](../shaders/lib/rayTracing/voxelClouds.glsl) intersects the ray with two horizontal slab planes and `sphereFar` first, exiting immediately when `rayEndDistance < rayStartDistance` and jumping straight to `rayStartDistance` so empty air below/above the cloud layer costs zero steps.
* **2D voxelization instead of 3D raymarching**: Clouds are voxelized onto a 2D `256 × 256` grid (`voxelSize = 16u`, two cloud patterns packed in `colortex4.rg`) extruded across `CLOUD_THICKNESS`, reducing traversal to 2D with `& 255` bitmask wrapping and a single `texelFetch` per crossed voxel.
* **Exact branchless 2D DDA**: Advance only across actual voxel boundaries with `uvec2 stepAxis = uvec2(equal(nextDist, vec2(closestDist)));` (no oversampling inside voxels, capped at `100u` steps), plus one analytical underside plane check (`if(nFeetPlayerPos.y < 0)`) to close the bottom face without extra DDA steps. `DOUBLE_LAYERED_CLOUDS` reuses the same texture by offsetting `cloudStartPos0` and swizzling `.yx`.
* **Clipped screen-space & volumetric marches**: [`rayTracer.glsl`](../shaders/lib/rayTracing/rayTracer.glsl) clips SSR/SSGI rays to screen bounds before stepping to prevent wasted off-screen steps; [`volumetricLight.glsl`](../shaders/lib/rayTracing/volumetricLight.glsl) scales `dynamicVolumetricLightSteps` with clipped `rayLength`.

### Moving Work to the Vertex Stage
Fullscreen passes run only 3–4 vertices, so frame-invariant work belongs in vertex shaders as `flat` varyings (with `noperspective` for screen UVs):
* Sky, light, sun/moon, and cloud colors and cloud start positions (`deferred1`, `composite`).
* Blur offsets (`composite9`/`10`), DOF blur scale (`composite7`), lens flare position/visibility (`composite11`), and auto-exposure tint (`composite14`).
* Shadow-space positions for basic passes (`gbuffers_basic`, `gbuffers_particles`).
* Single oversized triangle from `gl_VertexID` for `1 × 1` auto exposure (`composite13`).

Keep vertex math lean on high-poly meshes (terrain, entities) where vertex counts are large.

---

## Cost Map

### Pass Resolution

| Resolution | Passes |
|---|---|
| Shadow map (`shadowMapResolution`²) | All shadow programs |
| Full | Gbuffers, `deferred`, `deferred1`, `composite`, `composite3`–`composite7`, `composite12`, `composite14`, `final` |
| Half × half | `composite1`, `composite2`, `composite8`–`composite11` |
| `1 × 1` | `composite13` |

### Cost by Effect

| Effect | Where | Scales with |
|---|---|---|
| Gbuffers geometry | Gbuffers | Visible geometry, overdraw, and forward shading per fragment |
| Shadow sampling | Forward gbuffers | 1 tap (TAA) / 2 taps (no TAA) per lit fragment, 4 for SSS; skipped on back-facing non-SSS |
| Parallax occlusion | Terrain, entities, hand, block (LabPBR) | Up to `PARALLAX_STEPS` + `PARALLAX_SHADOW_STEPS` height fetches |
| Generated normals | Terrain, water, block (iPBR) | 3 extra albedo fetches per fragment |
| Water surface | `gbuffers_water` | 3 cell-noise evaluations (2 fetches each) + 1 `depthtex1` fetch |
| SSAO | `deferred`, `deferred1` | 4 depth fetches + 4-fetch box blur; skips sky, hand, and zero normals |
| SSR & SSGI | `deferred1`, `composite` | SSGI runs per shaded pixel; SSR runs when `smoothness >= 0.1`; marches `uint(rayLength)` steps (screen-clipped × `RAYTRACER_STEPS`) + `RAYTRACER_BISTEPS` + 1 color fetch on hit |
| Voxel clouds | `composite` (and sky reflections) | DDA steps inside the analytical cloud slab (capped at `100u` per layer) |
| Volumetric lighting | `composite1`–`composite3` | Up to 8 shadow fetches per half-res pixel (~2 per full-res pixel) + temporal blend + 1 upsample fetch |
| TAA / FXAA | `composite4` / `composite5` | TAA: 1 depth + 1 history + 5 scene fetches; FXAA: low-contrast early out, else up to 12 edge steps |
| Motion blur / DOF | `composite6` / `composite7` | Motion blur: 4 scene fetches (skips hand); DOF: 16 constant mip-level taps |
| Bloom & lens flare | `composite8`–`composite12` | Half-res: 5 tile builds, 5 fetches/axis blur, 8 taps/tile (40) upsample (empty space skipped); arithmetic lens flare |
| Auto exposure / Tonemap | `composite13` / `composite14` | 1 texel write + 1 mip fetch; arithmetic tonemap + 1 texel read |
| Final filters / Outlines | `final` / `deferred1` | CA adds 2 fetches, sharpen adds 4; outlines add 4 depth fetches |
| Vertex waves / LOD | Vertex shaders / DH & Voxy | Few trig ops per vertex; LOD discards overdraw and skips shadow-map sampling |

---

## Contributor Checklist

Before submitting shader changes, confirm that:
- no unintended texture fetches or unbounded loops were introduced;
- every `discard;` is immediately followed by `return;` (placed before expensive transforms/shading when possible);
- optional `uniform`, `attribute`, `in`/`out`, uniform-declaring `#include`, and `voxy.json` entries are guarded with `#if`/`#ifdef`;
- projection/modelview transforms use sparse projection, affine `mat3(M) * v + M[3].xyz`, or orthonormal transpose `v * mat3(M_inv)` instead of full `mat4 * vec4` or duplicate forward/inverse matrix uniforms;
- new features sit behind settings and disable whole composite passes in `shaders.properties` when off;
- gbuffers still populate every buffer lane expected downstream (never disabled in `shaders.properties`);
- buffer reuse order matches [BUFFERS.md](BUFFERS.md) and no lane is read after being overwritten;
- frame/primitive-invariant math lives in CPU custom uniforms, vertex shaders, or `const`;
- visual output is verified across dimensions and integrations (Distant Horizons, Voxy, Colorwheel, Physics Mod);
- formatting matches [CONTRIBUTION.md](../CONTRIBUTION.md).