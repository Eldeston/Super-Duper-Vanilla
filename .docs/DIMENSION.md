# Dimension Configuration

**Scope**: Per-dimension compile-time architecture, vanilla dimension presets, linear color/fog adapters, and extending dimension support  
**Related Docs**: [SETTINGS.md](SETTINGS.md) | [ARCHITECTURE.md](ARCHITECTURE.md) | [PROGRAMS.md](PROGRAMS.md) | [FEATURES.md](FEATURES.md)

---

## Contents

1. [Overview](#overview)
2. [Dimension Mapping](#dimension-mapping)
3. [Vanilla Dimension Presets](#vanilla-dimension-presets)
4. [Configuration Layers](#configuration-layers)
5. [Option Reference](#option-reference)
6. [Color Pipeline](#color-pipeline)
7. [Vanilla Fog Color](#vanilla-fog-color)
8. [Rules for Consumers](#rules-for-consumers)
9. [Adding or Extending Dimensions](#adding-or-extending-dimensions)
10. [Portability Note](#portability-note)

---

## Overview

Every dimension folder has its own `world.glsl` defining the same **59** options (**413** total across seven folders). All 59 options are player-facing in the shader menu (see [SETTINGS.md](SETTINGS.md#dimension-screens) for plain-English descriptions) and resolve at compile time, so disabled features add zero runtime cost.

Code outside `world.glsl` never reads a prefixed macro such as `WORLD0_SKY_CR`. It reads the resolved name (`WORLD_SKY_CR`), which always refers to the dimension currently being compiled.

---

## Dimension Mapping

`shaders/dimension.properties` maps Minecraft and modded dimension IDs to shader folders. Each folder contains thin `.vsh`/`.fsh` wrappers and one `world.glsl`.

| Folder | Dimensions | Option prefix | Menu screen |
|---|---|---|---|
| `world0` | `minecraft:overworld` | `WORLD0_` | Overworld |
| `world-1` | `minecraft:the_nether`, `minecraft:nether`, `undergarden:undergarden` | `WORLDn1_` | Nether |
| `world1` | `minecraft:the_end`, `minecraft:end` | `WORLD1_` | End |
| `world-2` | `dimdoors:public_pockets`, `dimdoors:dungeon_pockets` | `WORLDn2_` | Dimdoors: Pockets |
| `world-3` | `dimdoors:limbo` | `WORLDn3_` | Dimdoors: Limbo |
| `world-4` | `dimdoors:personal_pockets` | `WORLDn4_` | Dimdoors: Personal pockets |
| `world999` | `*` (any dimension not listed above) | `WORLD999_` | Wildcard dimension |

The prefix replaces `-` with `n` because `-` is not valid in GLSL identifiers.

Each wrapper includes, in order: `/lib/settings.glsl`, `/lib/utility/common.glsl`, the local `world.glsl`, `/lib/dimension/worldResolver.glsl`, then `/main/<program>.glsl`.

---

## Vanilla Dimension Presets

The three vanilla dimensions (`world-1`, `world0`, and `world1`) serve as reference archetypes showing how the feature flags and basic settings combine to create distinct worlds:

| Setting | `world0` (Overworld) | `world-1` (Nether) | `world1` (End) |
|---|---|---|---|
| **Archetype** | Full open-sky world with day cycle & weather | Enclosed cave world driven by vanilla biome fog | Constant-time void world with black hole & Aether sky |
| `SKYBOX` | `1` (On) | `0` (Off) | `0` (Off) |
| `CLOUDS` | `1` (On) | `0` (Off) | `0` (Off) |
| `WEATHER` | `1` (On) | `0` (Off) | `0` (Off) |
| `DAYCYCLE` | `1` (On — uses Day/Night/Twilight) | `0` (Off — uses Constant) | `0` (Off — uses Constant) |
| `SKYLIGHT` | `1` (Real skylight) | `0` (Fixed `SKYLIGHT_I`) | `0` (Fixed `SKYLIGHT_I`) |
| `LIGHT` | `1` (Directional sun/moon) | `0` (No directional light/shadows) | `1` (Directional light) |
| `STARS` | `1` (On) | `0` (Off) | `1` (On) |
| `AETHER` | `0` (Off) | `0` (Off) | `1` (On) |
| `SKYGROUND` | `1` (On) | `0` (Off) | `1` (On) |
| `VANILLAFOG` | `0` (Off) | `1` (On) | `0` (Off) |
| `SKYLIGHT_I` | `1.00` (unused while `SKYLIGHT == 1`) | `1.00` | `1.00` |
| `CELESTIAL` | `1` (Sun and moon) | `0` (None) | `2` (Black hole) |
| `CELESTIAL_SIZE` | `0.10` | `0.00` | `0.25` |
| `VANILLAFOG_MODE` | `0` (Replace) | `0` (Replace) | `0` (Replace) |
| `VANILLAFOG_STRENGTH` | `1.00` | `1.00` | `1.00` |

### Modded and Future Dimensions

Only `world-1`, `world0`, and `world1` are broken out above because they represent the three core presets. The dimension system is designed to grow beyond vanilla:

- **Existing modded support**: Dimensional Doors (`world-2`–`world-4`) has dedicated folders, Undergarden (`undergarden:undergarden`) shares the Nether preset (`world-1`), and `world999` acts as a wildcard fallback so any unmapped modded dimension renders cleanly and remains player-configurable.
- **Adding future dimensions**: Modded dimensions that match an existing archetype can be mapped directly in `shaders/dimension.properties`, or given a dedicated `world<id>/` folder with custom defaults.
- **Extending with new settings**: Contributors adding a new per-dimension capability should add the option across **every** `world.glsl` folder (vanilla, modded, and wildcard), wire it through `worldResolver.glsl` (and adapters if time-dependent), and register it in `shaders.properties` and `en_US.lang` so future and existing dimensions stay uniform. See [Adding or Extending Dimensions](#adding-or-extending-dimensions).

---

## Configuration Layers

| Layer | File | Role |
|---|---|---|
| Values | `shaders/world-X/world.glsl` | Defines `WORLD_ID`, `WORLD_PREFIX`, and all 59 prefixed options with their menu ranges |
| Resolver | `shaders/lib/dimension/worldResolver.glsl` | Maps each unprefixed `WORLD_<NAME>` to `<PREFIX>_<NAME>` |
| Adapters | `shaders/lib/dimension/{sky,light,fog,star}Adapter.glsl` | Convert options into linear colors and densities, including day-cycle blending |
| Consumers | `shaders/main/`, `shaders/lib/` | Call adapters or test resolved `WORLD_*` flags |

`WORLD_ID` and `WORLD_PREFIX` are the only identifiers in `world.glsl` that do not appear in the shader menu.

### Resolver

The resolver pastes prefix and suffix with `MACRO_CONCAT` (`shaders/lib/utility/common.glsl`):

```glsl
#define _MACRO_CONCAT(prefix, suffix) prefix##suffix
#define MACRO_CONCAT(prefix, suffix) _MACRO_CONCAT(prefix, suffix)
#define W_SYM(suffix) MACRO_CONCAT(WORLD_PREFIX, suffix)

#define WORLD_SKYBOX W_SYM(_SKYBOX)
```

Two-level indirection is required so `WORLD_PREFIX` expands before token pasting.

### Adapters

| Adapter | Functions | Returns |
|---|---|---|
| `skyAdapter.glsl` | `worldSkyColor()` | Linear sky color with vanilla fog mode applied |
| `lightAdapter.glsl` | `worldLightColor()`, `worldSunLight()` | Linear directional light color |
| `fogAdapter.glsl` | `worldFogTotalDensity()`, `worldFogVerticalDensity()` | Atmospheric fog densities |
| `starAdapter.glsl` | `worldStarIntensity()` | Procedural star intensity |

When `WORLD_DAYCYCLE == 1`, the sky, fog, and star adapters blend Night, Twilight, and Day via `lerp` over `dayCycle` (`0`–`2`); the light adapter blends Twilight and Day with `twilightPhase` in `worldSunLight()` and switches to `worldLightNight()` at `dayCycle <= 1.0`. When `WORLD_DAYCYCLE == 0`, every adapter returns its Constant (`C`) value.

---

## Option Reference

For player-facing menu labels and visual explanations, see [SETTINGS.md](SETTINGS.md#dimension-screens). This section summarizes the macro naming conventions and compile-time behavior.

Suffix convention: **`C`** = constant (`WORLD_DAYCYCLE == 0`), **`D`** = day, **`N`** = night, **`T`** = twilight (`WORLD_DAYCYCLE == 1`).

### Compile-Time Notes

- **Features (`WORLD_*`, `0` or `1`)**: `SKYBOX`, `CLOUDS`, `WEATHER`, `DAYCYCLE`, `SKYLIGHT`, `LIGHT`, `STARS`, `AETHER`, `SKYGROUND`, `VANILLAFOG`. Always test with `#if WORLD_X == 1`.
- **`SKYLIGHT` polarity**: `1` reads real skylight from the lightmap; `0` assumes no open sky and substitutes the fixed `WORLD_SKYLIGHT_I` value.
- **`LIGHT == 0` shading inversion**: When `WORLD_LIGHT == 0`, directional sky occlusion in `complexShadingForward.glsl` and `complexShadingLOD.glsl` inverts its normal polarity for under-lit cave/Nether-style shading.
- **Basic (`WORLD_*`)**: `SKYLIGHT_I`, `CELESTIAL` (`0` None, `1` Sun/Moon, `2` Black hole), `CELESTIAL_SIZE`, `VANILLAFOG_MODE` (`0` Replace, `1` Blend, `2` Multiply), `VANILLAFOG_STRENGTH`.
- **Time-of-day patterns**:
  - `LIGHT_{C,D,N,T}{R,G,B}` (`0`–`255`) and `LIGHT_{C,D,N,T}I` — directional light color & intensity (`RGB * (I / 255)` → `toLinear`)
  - `SKY_{C,D,N,T}{R,G,B}` (`0`–`255`) and `SKY_{C,D,N,T}I` — sky dome and outdoor sky ambient color (`RGB * (I / 255)` → `toLinear`)
  - `FOG_TOTAL_{C,D,N,T}I` and `FOG_VERTICAL_{C,D,N,T}I` — consumed by `lib/atmospherics/fogRender.glsl`
  - `STAR_{C,D,N,T}I` — star brightness (used only when `WORLD_STARS == 1`)

### Option Count

| Group | Options |
|---|---:|
| Features | 10 |
| Basic | 5 |
| Stars | 4 |
| Light (`RGB` + `I` × 4 states) | 16 |
| Sky (`RGB` + `I` × 4 states) | 16 |
| Fog (Total + Vertical × 4 states) | 8 |
| **Total per dimension** | **59** |

Seven folders × 59 = **413** options.

---

## Color Pipeline

Adapters return **linear** colors. Each state's color converts once and constant-folds at compile time:

```glsl
toLinear(vec3(R, G, B) * (I / 255.0))
```

Day/night/twilight blending runs in linear space. Sky and lens-flare fragments still operate in sRGB; they receive `sRGB*Col` varyings converted in the vertex stage via `toSRGB`.

| Helper | Definition | Notes |
|---|---|---|
| `toLinear(x)` | `((2.10545 + x) * (0.0231872 + x)) * x * 0.315206` | Polynomial approximation; folds on constants |
| `toSRGB(x)` | `(inversesqrt(x) - 0.126893) * x * 1.14374` | Inverse of `toLinear` |

---

## Vanilla Fog Color

When `WORLD_VANILLAFOG == 1`, `skyAdapter.glsl` reads the vanilla fog color as `squared(fogColor)`:

| `VANILLAFOG_MODE` | Result |
|---|---|
| `0` Replace | `fog` (`VANILLAFOG_STRENGTH` ignored) |
| `1` Blend | `mix(baseSky, fog, STRENGTH)` |
| `2` Multiply | `baseSky * mix(vec3(1.0), fog, STRENGTH)` |

`baseSky` is the Day/Night/Twilight blend (`WORLD_DAYCYCLE == 1`) or the Constant color (`WORLD_DAYCYCLE == 0`).

---

## Rules for Consumers

1. **Test value, not existence**: Use `#if WORLD_X == 1`. Never `#ifdef WORLD_X`, which is always true because every flag is defined as `0` or `1`.
2. **Respect conditional uniform declarations**:

| Uniforms | Declared only when |
|---|---|
| `dayCycle` | `WORLD_DAYCYCLE == 1` |
| `twilightPhase` (and `lightAdapter.glsl`) | `WORLD_LIGHT == 1 && WORLD_DAYCYCLE == 1` |
| `dayCycleAdjust` | `WORLD_DAYCYCLE == 1` (plus `WORLD_LIGHT == 1 && WORLD_CELESTIAL == 1` in `deferred1`/`composite` fragments; cloud vertices also require `WORLD_LIGHT == 1 && WORLD_CLOUDS == 1 && CLOUD_TYPE != 0`) |
| `rainStrength` | `WORLD_WEATHER == 1` (plus `WORLD_LIGHT == 1` in forward/LOD gbuffers and `WORLD_LIGHT == 1 && WORLD_SKYLIGHT == 1` in `composite1`) |
| `fogColor` | `WORLD_VANILLAFOG == 1` (except `deferred1`/`composite` fragments, which declare it unconditionally for underwater/lava fog, and `composite3` vertex fallback when volumetrics or shadows are off) |

3. **Call adapters**: Use `worldSkyColor()`, `worldLightColor()`, `worldSunLight()`, `worldFogTotalDensity()`, `worldFogVerticalDensity()`, and `worldStarIntensity()` instead of reading `WORLD_SKY_*` or `WORLD_LIGHT_*` directly.
4. **Gate work at compile time**: Guard unused paths with `#if WORLD_X == 1` so disabled features compile out cleanly. See [OPTIMIZATION.md](OPTIMIZATION.md).

---

## Adding or Extending Dimensions

### Adding a New Dimension Folder

1. Copy an existing folder (`world0` is the most complete) to `shaders/world<id>/`.
2. In `world.glsl`, set `WORLD_ID` and a unique `WORLD_PREFIX`, then rename all 59 option macros to that prefix (duplicate macro names across folders collide into one menu option).
3. Map the dimension ID in `shaders/dimension.properties` (if a modded dimension fits an existing preset, map it there instead of duplicating a folder).
4. Add the dimension's screens and composite enable lines to `shaders/shaders.properties`, and add localized labels/comments to `shaders/lang/en_US.lang` following [SETTINGS.md](SETTINGS.md#configuration).
5. Verify all 59 options are defined — a missing option only triggers a compile error when entering that dimension.

### Adding a New Per-Dimension Setting

1. Add the prefixed option macro (with its menu range) to **every** `shaders/world*/world.glsl` folder so all vanilla, modded, and wildcard dimensions stay consistent.
2. Map the unprefixed `WORLD_<OPTION>` name in `shaders/lib/dimension/worldResolver.glsl` and update the relevant adapter in `shaders/lib/dimension/` if it participates in time-of-day blending.
3. Register the prefixed options on every dimension screen in `shaders/shaders.properties` and document them in `shaders/lang/en_US.lang` and [SETTINGS.md](SETTINGS.md#dimension-screens).

---

## Portability Note

The resolver uses GLSL `##` token pasting (standard since GLSL 1.20, valid in `330 compatibility`). Each paste must yield a single valid token (e.g. `WORLD0` + `_SKYBOX`) to satisfy strict preprocessors such as AMD's; two-level `MACRO_CONCAT` ensures `WORLD_PREFIX` expands before pasting.

Confirmed working on Intel, AMD, NVIDIA, and Mesa (macOS untested). If a driver ever rejects token pasting, the fallback is emitting each dimension's `WORLD_*` aliases directly in `world.glsl`.