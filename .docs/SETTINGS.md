# Settings Wiki

**Scope**: Player-facing shader menu options, performance profiles, shared per-dimension settings, and source-side developer constants  
**Related Docs**: [DIMENSION.md](DIMENSION.md) | [FEATURES.md](FEATURES.md) | [IPBR.md](IPBR.md) | [OPTIMIZATION.md](OPTIMIZATION.md)

---

## Contents

1. [Reading This Wiki](#reading-this-wiki)
2. [Profiles](#profiles)
3. [Debug](#debug)
4. [Post](#post)
5. [Camera](#camera)
6. [Tonemap](#tonemap)
7. [Lighting](#lighting)
8. [Ray Tracing](#ray-tracing)
9. [Atmospherics](#atmospherics)
10. [World](#world)
11. [PBR](#pbr)
12. [Configuration](#configuration)
13. [Developers](#developers)

---

## Reading This Wiki

- **UI label** matches the exact English option name in `shaders/lang/en_US.lang`.
- **Setting** is the macro or constant identifier in `shaders/lib/settings.glsl`, `shaders/lib/lighting/shdSampleVar.glsl`, or `shaders/world-X/world.glsl`.
- Toggle states are written as **On** or **Off**. Numeric ranges and defaults are shown directly in the shader menu and are omitted here so this guide focuses on what each setting visibly changes, what it depends on, and how it affects performance.
- Menu layout, profile inheritance, and slider registrations live in `shaders/shaders.properties`. Source-only constants that never appear in the menu are listed under [Developers](#developers).

---

## Profiles

The shader menu provides five presets: **Potato**, **Low**, **Medium (Default)**, **High**, and **Ultra**. Each profile inherits from the one before it in `shaders/shaders.properties`.

| UI label | ID | What it enables or changes |
|---|---|---|
| Potato | `POTATO` | Lightest baseline: vanilla clouds (`CLOUD_TYPE:0`), FXAA (`ANTI_ALIASING:1`), PBR Off (`PBR_MODE:0`), `shadowDistance:128.0`; disables shadows, shadow color/filter, SSAO, volumetrics, rough reflections, previous-frame bounces, SSR, bloom, and sharpening |
| Low | `LOW` | Adds voxel clouds (`CLOUD_TYPE:1`), Basic PBR (`PBR_MODE:1`), shadows, SSR, and bloom; sets `RAYTRACER_STEPS:8`, `RAYTRACER_BISTEPS:2`, `shadowMapResolution:512`, `UNDERWATER_CAUSTICS:0` |
| Medium (Default) | `MEDIUM` | Adds volumetrics, shadow color and soft shadow filtering, rough reflections, SSAO, and previous-frame bounces; switches AA to TAA, `RAYTRACER_STEPS:16`, `RAYTRACER_BISTEPS:4`, `shadowMapResolution:1024`, `UNDERWATER_CAUSTICS:1` |
| High | `HIGH` | Upgrades to Integrated PBR (`PBR_MODE:2`), `RAYTRACER_STEPS:32`, and `shadowMapResolution:2048` |
| Ultra | `ULTRA` | Upgrades to `RAYTRACER_STEPS:64`, image sharpening On, `shadowMapResolution:4096`, `shadowDistance:256.0`, and Full caustics (`UNDERWATER_CAUSTICS:2`) |

No profile selects **Lab PBR 1.3** (`PBR_MODE:3`) automatically because it requires a LabPBR 1.3 resource pack; enable it manually under [PBR](#pbr).

---

## Debug

Accessed by clicking the title banner at the top of the shader menu (`Super Duper Vanilla v1.3.9.h3`).

| UI label | Setting | What it does |
|---|---|---|
| Color mode | `COLOR_MODE` | Overrides block/entity albedo while keeping lighting and materials active: `0` Off (normal textures), `1` White Mode (clay render), `2` Black Mode (lighting/reflection isolation), `3` Foliage Mode (leaves foliage colored, makes other blocks white) |
| Buffer view | `BUFFER_VIEW` | Replaces the screen output with an internal shader buffer for debugging. **Leave at `3` for normal play** (final tonemapped image). `0`–`7` show `colortex0`–`colortex7`, `-1`–`-3` show `depthtex0`–`depthtex2`, `-4` shows `shadowcolor0`, and `-5`–`-6` show Distant Horizons depth textures (requires Distant Horizons) |

---

## Post

| UI label | Setting | What it does |
|---|---|---|
| Outlines | `OUTLINES` | Draws edge outlines around geometry: `0` Off, `1` Standard (crisp silhouette edges), `2` Dungeons (Minecraft Dungeons / SDGP-style stylized edge highlights) |
| Outline brightness | `OUTLINE_BRIGHTNESS` | Controls outline shading: negative values (`-1.00`) draw dark/black outlines, positive values (`1.00`) draw bright highlighted edges, and `0.00` hides them. Only used when Outlines is not Off |
| Outline pixel size | `OUTLINE_PIXEL_SIZE` | Sets outline thickness in screen pixels; larger values produce thicker, bolder lines. Only used when Outlines is not Off |
| Retro filter | `RETRO_FILTER` | Pixelates the final image into a lower-resolution retro look (scaled by `0.5 / MC_RENDER_QUALITY`). Works best at lower render quality |
| Anti aliasing | `ANTI_ALIASING` | Smooths jagged edges: `0` OFF, `1` FXAA (fast, works with custom-resolution screenshots), `2` TAA (smooths jagged edges and ray-traced/shadow noise over time, but incompatible with custom-resolution screenshots), `3` Lite TAA + FXAA (TAA without projection jitter to reduce flicker, followed by FXAA) |
| Sharpen filter | `SHARPEN_FILTER` | Restores crispness if anti-aliasing makes the image look soft. Only applies when Anti aliasing is not Off. High performance impact |

---

## Camera

Sub-screen under **Post → Camera settings**.

| UI label | Setting | What it does |
|---|---|---|
| Depth of field | `DOF` | Blurs the background and foreground outside the center focus distance like a camera lens. Works best with anti-aliasing enabled |
| Depth of field strength | `DOF_STRENGTH` | Controls how strongly out-of-focus areas blur. Only used when Depth of field is On |
| Chromatic aberration | `CHROMATIC_ABERRATION` | Separates red and blue color channels toward the edges of the screen for a subtle camera-lens fringe |
| Aberration pixel size | `ABERRATION_PIXEL_SIZE` | Distance in pixels that the red and blue channels split apart at the screen edges; higher values make the fringe more pronounced. Only used when Chromatic aberration is On |
| Bloom | `BLOOM` | Adds a soft glow around bright light sources, the sun, emissive blocks, and bright highlights. Low performance impact |
| Bloom strength | `BLOOM_STRENGTH` | Adjusts how bright the bloom glow appears. Only used when Bloom is On |
| Lens flare | `LENS_FLARE` | Draws stylized optical streaks and rings across the screen when looking toward the sun, moon, or black hole |
| Lens flare strength | `LENS_FLARE_STRENGTH` | Adjusts how bright and noticeable the lens flare appears. Only used when Lens flare is On |
| Vignette | `VIGNETTE` | Softly darkens the outer corners and edges of the screen to draw focus toward the center |
| Vignette strength | `VIGNETTE_STRENGTH` | Controls how heavily the corners darken. Only used when Vignette is On |
| Motion blur | `MOTION_BLUR` | Blurs the screen slightly when turning the camera quickly to smooth perceived motion |
| Motion blur strength | `MOTION_BLUR_STRENGTH` | Controls how strong the blur trail is during camera movement. Only used when Motion blur is On |

---

## Tonemap

Sub-screen under **Post → Tonemap settings**. Controls how high-dynamic-range scene brightness is mapped to your monitor.

| UI label | Setting | What it does |
|---|---|---|
| Contrast | `CONTRAST` | Widens or narrows the gap between bright and dark tones; higher values look punchier, lower values look flatter |
| Saturation | `SATURATION` | Adjusts overall color vividness (`0.00` is grayscale, `1.00` is neutral, higher values make colors richer) |
| White point | `WHITE_POINT` | Brightness threshold where intense highlights clip to pure white; lower values blow out bright highlights sooner, higher values keep more highlight detail |
| Shoulder strength | `SHOULDER_STRENGTH` | Compresses bright highlights in the tonemap curve while boosting midtone/highlight punch; higher values produce a firmer, brighter roll-off |
| Auto exposure | `AUTO_EXPOSURE` | Automatically brightens dark interiors and dims bright outdoors in real time, similar to human eyes adapting. Does not work with custom-resolution screenshots |
| Auto exposure speed | `AUTO_EXPOSURE_SPEED` | How quickly brightness adapts when moving between light and dark areas; higher values adapt faster. Only used when Auto exposure is On |
| Exposure | `EXPOSURE` | Overall image brightness multiplier applied before tonemapping |
| Min exposure | `MINIMUM_EXPOSURE` | Lowest brightness floor Auto exposure can adapt to; lower values let dark caves and nights brighten more. Only used when Auto exposure is On |
| Red tint | `TINT_R` | Scales the red channel of the final image (`255` is neutral) |
| Green tint | `TINT_G` | Scales the green channel of the final image (`255` is neutral) |
| Blue tint | `TINT_B` | Scales the blue channel of the final image (`255` is neutral) |

---

## Lighting

| UI label | Setting | What it does |
|---|---|---|
| Shadowmapping | `SHADOW_MAPPING` | Renders real-time directional shadows from terrain, blocks, and clouds. When Off, falls back to fast lightmap-based fake shadows. Low performance impact |
| Shadowmap color | `SHADOW_COLOR` | Lets stained glass, water, and other tinted translucent blocks cast colored shadows. Requires Shadowmapping. Medium performance impact |
| Shadowmap filter | `SHADOW_FILTER` | Softens pixelated shadow edges using a noise-based filter (best paired with TAA). Requires Shadowmapping. Medium performance impact |
| Entity shadows | `ENTITY_SHADOWS` | Lets mobs, players, and other entities cast real-time shadows (up to half the shadow distance). Requires Shadowmapping |
| Block entity shadows | `BLOCK_ENTITY_SHADOWS` | Lets chests, signs, banners, beds, and other block entities cast real-time shadows. Requires Shadowmapping |
| Underwater caustics | `UNDERWATER_CAUSTICS` | Projects shimmering refracted light patterns through water: `0` OFF, `1` Underwater (only while the camera is submerged; moderate cost), `2` Full (always visible from above and below water; heavy cost). Requires Shadowmap color |
| SSAO | `SSAO` | Screen-space ambient occlusion — adds soft contact shading in block corners, crevices, and overhangs to ground objects. Medium performance impact |
| Ambient lighting | `AMBIENT_LIGHTING` | Baseline brightness floor in unlit caves and shadows. Raise to soften pitch-black darkness, set to `0.00` for darker, more realistic GI with SSGI, or set to `0.50` for night-vision-like visibility |

### Shadow Map and Light Path

Defined in `shaders/lib/lighting/shdSampleVar.glsl` and shown on the **Lighting** screen.

| UI label | Setting | What it does |
|---|---|---|
| Shadowmap resolution | `shadowMapResolution` | Texture size of the shadow map (`512` is light, `1024` is balanced, `2048`+ is heavy). Higher values produce crisper shadows at higher GPU cost. Requires Shadowmapping |
| Shadowmap distance | `shadowDistance` | How far in blocks real-time shadows render from the camera. Larger values cover more of your render distance but spread the same shadow resolution thinner, making nearby shadows softer. Requires Shadowmapping |
| Light path angle | `sunPathRotation` | Tilts the sun and moon's path across the sky in degrees, shifting shadow angles and sky orientation |

---

## Ray Tracing

Sub-screen under **Lighting → Ray tracing settings**.

| UI label | Setting | What it does |
|---|---|---|
| SSGI | `SSGI` | Experimental screen-space global illumination — bounces indirect colored light from visible lit surfaces into nearby shadows. Works best with TAA enabled |
| SSR | `SSR` | Screen-space reflections — reflects visible on-screen geometry on water, ice, metals, wet surfaces, and smooth PBR blocks. Low performance impact |
| Raytracer steps | `RAYTRACER_STEPS` | How many search steps SSR and SSGI take across the screen (`8` light, `16` moderate, `32`+ heavy). Higher values reduce gaps and missed reflections at higher GPU cost. Only used when SSR or SSGI is On |
| Raytracer refinement steps | `RAYTRACER_BISTEPS` | Binary-search steps that refine the exact hit point once a ray finds a surface (`2` light, `4`+ heavier). Improves reflection and GI accuracy, especially at lower step counts. Only used when SSR or SSGI is On |
| Rough reflections | `ROUGH_REFLECTIONS` | Scatters reflections on semi-rough surfaces so they look frosted/blurred instead of mirror-sharp. May look noisy without TAA. Medium performance impact |
| Previous frame buffer | `PREVIOUS_FRAME` | Feeds the previous frame's lit scene back into SSR and SSGI so reflections can reflect other reflections and indirect light can bounce multiple times. Only affects SSR and SSGI. Medium performance impact |

---

## Atmospherics

| UI label | Setting | What it does |
|---|---|---|
| Sun/moon type | `SUN_MOON_TYPE` | Sets the shape of the sun and moon (and their specular reflection on water/surfaces): `0` Squircle, `1` Round, `2` Vanilla, `3` Square. Vanilla only applies in dimensions where Celestial body is Sun and moon, Directional light is On, and Day cycle is On |
| Sun/moon intensity | `SUN_MOON_INTENSITY` | Brightness of the visible sun/moon disc and its specular glare on reflective surfaces |
| Volumetric lighting | `VOLUMETRIC_LIGHTING` | Renders atmospheric god rays and light shafts streaming through trees, terrain gaps, and clouds. Medium performance impact |
| Volumetric lighting strength | `VOLUMETRIC_LIGHTING_STRENGTH` | Controls how strong volumetric god rays (and the fallback atmospheric sun glow when Volumetric lighting is Off) appear; `0.00` disables both completely |
| Border fog | `BORDER_FOG` | Fades distant chunks into the sky near the edge of your render distance to hide abrupt chunk cutoffs |
| Ground fog strength | `GROUND_FOG_STRENGTH` | Controls the intensity of low-lying atmospheric mist and ground haze |
| Skybox brightness | `SKYBOX_BRIGHTNESS` | Scales the brightness of custom resource-pack skyboxes. Only applies in dimensions where Skybox is On |

### Cloud Settings

Sub-screen under **Atmospherics → Cloud settings** (`Cloud type` also appears on the main **Atmospherics** screen).

| UI label | Setting | What it does |
|---|---|---|
| Cloud type | `CLOUD_TYPE` | Switches between `0` Vanilla (Minecraft's default flat clouds with shader lighting) and `1` Voxel (3D ray-marched blocky shader clouds). Low performance impact |
| Double layered clouds | `DOUBLE_LAYERED_CLOUDS` | Adds a second, higher layer of voxel clouds. Only applies to Voxel clouds. Minor performance cost |
| Dynamic clouds | `DYNAMIC_CLOUDS` | Makes voxel cloud coverage shift over time and thicken during rain/storms. Only applies to Voxel clouds |
| Fade speed | `FADE_SPEED` | How quickly dynamic voxel clouds drift between clear and overcast phases. Only used when Dynamic clouds is On and Cloud type is Voxel |
| 2nd cloud height | `SECOND_CLOUD_HEIGHT` | Vertical offset (in blocks above the primary cloud layer) for the second voxel cloud layer. Only used when Double layered clouds is On and Cloud type is Voxel |
| Cloud thickness | `CLOUD_THICKNESS` | Vertical thickness of voxel clouds in blocks. Only applies to Voxel clouds |

---

## World

| UI label | Setting | What it does |
|---|---|---|
| Terrain animation | `TERRAIN_ANIMATION` | Animates leaves, tall grass, flowers, crops, vines, lanterns, and other waving land foliage in the wind |
| Water animation | `WATER_ANIMATION` | Animates liquid surfaces and underwater plants (kelp, seagrass) with gentle wave motion |
| Weather animation | `WEATHER_ANIMATION` | Sways falling rain and snow particles in the wind |
| Timelapse mode | `TIMELAPSE_MODE` | Syncs shader animations to Minecraft world time instead of real frame time so sped-up timelapses animate smoothly: `0` OFF, `1` Fragment (water normals and sky only), `2` Full (water normals, sky, and waving geometry). Does not affect vanilla clouds, skyboxes, or the sun/moon |
| Wind speed | `WIND_SPEED` | How fast wind-blown plants, hanging objects, and weather sway |
| Current speed | `CURRENT_SPEED` | How fast water surfaces and underwater plants move |
| Wind frequency | `WIND_FREQUENCY` | How tightly packed the wind wave pattern is across space; higher values create busier, choppier swaying |
| Current frequency | `CURRENT_FREQUENCY` | How tightly packed liquid and underwater wave patterns are; higher values create choppier motion |
| World curvature | `WORLD_CURVATURE` | Bends distant terrain vertically to create a curved-planet (or inverted-bowl) horizon illusion |
| World curvature size | `WORLD_CURVATURE_SIZE` | Controls curve radius and direction: positive values curve distant terrain **downward** like a globe, negative values curve **upward** like a bowl, and smaller magnitudes (e.g., `128`) bend much more steeply than larger ones (`4096`). Only used when World curvature is On |

---

## PBR

| UI label | Setting | What it does |
|---|---|---|
| PBR mode | `PBR_MODE` | Controls material reflections, metals, and emissives: `0` OFF (flat vanilla shading), `1` Basic PBR (lightweight built-in material rules for vanilla textures), `2` Integrated PBR (full built-in material rules plus rough-reflection smoothness on stone, soil, and similar blocks when Rough reflections is On), `3` Lab PBR 1.3 (reads `_n`/`_s` material maps from a LabPBR 1.3 resource pack) |
| Specular highlights | `SPECULAR_HIGHLIGHTS` | Renders direct shiny highlights from the sun, moon, or black hole on water, metals, and smooth surfaces |
| Enviro PBR materials | `ENVIRONMENT_PBR` | Lets surfaces react to the environment — most visibly adding puddles and glossy rain wetness on exposed outdoor blocks. Rain wetness requires Weather to be On in the dimension |
| Subsurface scattering | `SUBSURFACE_SCATTERING` | Lets sunlight glow warmly through thin or translucent organic materials such as leaves, grass, crops, and coral |
| Emissive intensity | `EMISSIVE_INTENSITY` | Multiplier for self-lit PBR textures (such as glowing ores, redstone, eyes, and sculk veins). Does not change vanilla block lightmaps. Requires PBR mode not Off |
| Normal strength | `NORMAL_STRENGTH` | Scales how deep and pronounced surface bumps appear for LabPBR normal maps and auto-generated normals |
| Slope normals | `SLOPE_NORMALS` | Computes crisp stepped edge normals for parallax-occluded surfaces. Disable when using high-resolution resource packs that supply smooth normal maps |
| Directional lightmaps | `DIRECTIONAL_LIGHTMAPS` | Shades block-light sources (torches, lanterns, glowstone) according to surface bump direction so light catches textured edges. Requires LabPBR normals or Auto gen normals |
| Directional lightmaps strength | `DIRECTIONAL_LIGHTMAP_STRENGTH` | Controls how strongly bumps catch directional block light. Only used when Directional lightmaps is On |

### Parallax Occlusion

Sub-screen under **PBR → Parallax occlusion settings**. Requires **PBR mode** set to **Lab PBR 1.3** and a LabPBR resource pack with height maps.

| UI label | Setting | What it does |
|---|---|---|
| Parallax occlusion | `PARALLAX_OCCLUSION` | Uses resource-pack height maps to give flat block textures realistic 3D recessed depth |
| Parallax depth | `PARALLAX_DEPTH` | Maximum apparent depth of the 3D relief; higher values carve deeper grooves and bricks. Only used when Parallax occlusion is On |
| Parallax steps | `PARALLAX_STEPS` | Ray-marching samples used to trace parallax depth; higher values eliminate stair-stepping layers at steeper viewing angles but cost more performance. Only used when Parallax occlusion is On |
| Parallax shadows | `PARALLAX_SHADOW` | Casts tiny self-shadows inside recessed grooves and ridges on parallax surfaces. Only used when Parallax occlusion is On |
| Parallax shadow steps | `PARALLAX_SHADOW_STEPS` | Ray-marching samples used for parallax self-shadows; higher values make recessed shadows cleaner at higher GPU cost. Only used when Parallax shadows is On |

### iPBR Material Subpages

Sub-screen under **PBR → iPBR settings**. Holds auto-generated normals plus procedural material pages for water, lava, and sculk.

| UI label | Setting | What it does |
|---|---|---|
| Auto gen normals | `NORMAL_GENERATION` | Automatically generates bump normals from block textures so vanilla-style packs gain 3D surface texture without a PBR resource pack. Disabled when PBR mode is Lab PBR 1.3 |
| Auto gen normal resolution | `NORMAL_GENERATION_RESOLUTION` | Texture resolution assumed when sampling neighboring pixels for auto-generated normals (match your resource pack's resolution, e.g., `16` for vanilla). Minor performance effect. Only used when Auto gen normals is On |

#### Water Material Settings

| UI label | Setting | What it does |
|---|---|---|
| Water noise | `WATER_NOISE` | Adds subtle stylized brightness variation across water, inspired by the Super Duper Graphics Pack |
| Water brightness | `WATER_BRIGHTNESS` | Adjusts water surface brightness; lower values give deeper, darker water tones |
| Water normalmap | `WATER_NORMAL` | Generates animated surface ripples and waves for water reflections and specular glare |
| Water normalmap blur size | `WATER_BLUR_SIZE` | Smoothness of the procedural wave normals; smaller values create sharper, crisper ripples, larger values make gentler, smoother swells. Only used when Water normalmap is On |
| Water normalmap depth size | `WATER_DEPTH_SIZE` | Steepness of the procedural waves; smaller values give stronger, deeper-looking waves. Only used when Water normalmap is On |
| Water tile size | `WATER_TILE_SIZE` | World-space scale of the procedural water pattern; larger values stretch ripples across wider blocks, smaller values make finer ripples |
| Water absorption | `WATER_STYLIZE_ABSORPTION` | Shifts underwater visibility and tint based on depth so shallow water stays clear while deep oceans look rich and dark |
| Water foam | `WATER_FOAM` | Draws shoreline foam where water meets solid blocks, terrain edges, and entities |
| Flat water albedo | `WATER_FLAT` | Replaces the vanilla water texture with a clean, uniform color so only shader ripples, foam, and absorption show |

#### Lava Material Settings

| UI label | Setting | What it does |
|---|---|---|
| Lava brightness | `LAVA_BRIGHTNESS` | Adjusts overall lava glow and color brightness; lower values make lava darker |
| Lava noise | `LAVA_NOISE` | Varies lava brightness with stylized flowing noise inspired by Minecraft Dungeons |
| Lava tile size | `LAVA_TILE_SIZE` | World-space scale of the procedural lava noise; larger values stretch glowing patches across more blocks |

#### Sculk Material Settings

| UI label | Setting | What it does |
|---|---|---|
| Sculk brightness | `SCULK_BRIGHTNESS` | Adjusts the brightness of glowing sculk emissives; lower values dim the glow |
| Sculk noise | `SCULK_NOISE` | Animates sculk emissives with shimmering procedural noise |
| Sculk tile size | `SCULK_TILE_SIZE` | Density of the procedural sculk noise pattern; larger values pack finer glowing specks per block, smaller values make broader patches |

---

## Configuration

The **Configuration** screen holds per-dimension settings and the global **Block light settings** page.

```
Configuration
├── Vanilla dimensions
│   ├── Overworld settings
│   ├── Nether settings
│   └── End settings
├── Dimensional Doors
│   ├── Dimdoors: Pockets settings
│   ├── Dimdoors: Limbo settings
│   └── Dimdoors: Personal pockets settings
├── Wildcard dimension settings
└── Block light settings
```

### Dimension Screens

Every dimension screen exposes the **exact same 59 options**, organized into six sub-screens (**Features**, **Basic**, **Day**, **Night**, **Twilight**, and **Constant**). Changing a dimension's look means adjusting its values rather than learning a different menu. **Wildcard dimension settings** applies to any modded dimension not explicitly mapped in `shaders/dimension.properties`.

In source files, each dimension gives these options its own prefix (for example `WORLD0_` for the Overworld or `WORLDn1_` for the Nether), while shared code reads the unprefixed `WORLD_*` names below. Options belonging to a disabled feature remain visible in the menu because Iris cannot hide options conditionally, but they have no effect and cost nothing at runtime. See [DIMENSION.md](DIMENSION.md#vanilla-dimension-presets) for how the Overworld, Nether, and End are configured by default and how to add or extend dimension support.

#### Features (On / Off)

| UI label | Generic ID | What it does in this dimension |
|---|---|---|
| Skybox | `WORLD_SKYBOX` | Renders custom resource-pack skyboxes |
| Clouds | `WORLD_CLOUDS` | Enables clouds (either vanilla or voxel clouds, depending on `Cloud type`) |
| Weather | `WORLD_WEATHER` | Enables rain, snow, thunder darkening, and outdoor rain wetness |
| Day cycle | `WORLD_DAYCYCLE` | Transitions light, sky, fog, and stars through **Day**, **Twilight**, and **Night**. When Off, the dimension uses the **Constant** screen at all times |
| Real skylight | `WORLD_SKYLIGHT` | When On, uses Minecraft's real skylight level so caves and roofs darken naturally. When Off (as in the Nether or End), uses the fixed **Skylight amount** instead |
| Directional light | `WORLD_LIGHT` | Enables directional sun/moon lighting, real-time shadows, specular highlights, and lens flare |
| Stars | `WORLD_STARS` | Draws SDV's procedural shader star field (separate from vanilla stars) |
| Aether | `WORLD_AETHER` | Draws a glowing Aether-style atmospheric layer in the sky (used by default in the End) |
| Sky ground | `WORLD_SKYGROUND` | Darkens the sky dome below the horizon so the void under distant terrain blends cleanly |
| Vanilla fog color | `WORLD_VANILLAFOG` | Feeds Minecraft's biome/dimension fog color into the shader sky (used by default in the Nether so crimson/warped/basalt biomes tint the atmosphere) |

#### Basic

| UI label | Generic ID | What it does in this dimension |
|---|---|---|
| Skylight amount | `WORLD_SKYLIGHT_I` | Fixed ambient sky-light level (`0` fully dark, `1` fully lit). Only used when **Real skylight** is Off |
| Celestial body | `WORLD_CELESTIAL` | Sets what is drawn in the sky (and reflected on water/shiny blocks): `0` None, `1` Sun and moon, `2` Black hole. Only drawn when **Directional light** is On |
| Celestial size | `WORLD_CELESTIAL_SIZE` | Apparent size of the sun, moon, or black hole in the sky and in specular reflections |
| Vanilla fog mode | `WORLD_VANILLAFOG_MODE` | How the game's vanilla fog color combines with the shader sky: `0` Replace (uses vanilla fog color directly), `1` Blend (mixes between sky and vanilla fog), `2` Multiply (tints the shader sky by vanilla fog). Only used when **Vanilla fog color** is On |
| Vanilla fog strength | `WORLD_VANILLAFOG_STRENGTH` | How strongly vanilla fog mixes in (`0` none, `1` full). Only used when **Vanilla fog color** is On and mode is **Blend** or **Multiply** |

#### Day, Night, Twilight, and Constant

These four sub-screens share the same 11 sliders. When **Day cycle** is On, SDV blends smoothly across **Day** (`D`), **Twilight** (`T`), and **Night** (`N`); when **Day cycle** is Off, only **Constant** (`C`) is used.

| UI label | Generic ID pattern | What it does |
|---|---|---|
| Light red / green / blue | `WORLD_LIGHT_{D,N,T,C}{R,G,B}` | RGB color (`0`–`255`) of the directional light (sun, moon, or ambient directional beam), specular glare, volumetrics, and lens flare. Needs **Directional light** On |
| Light intensity | `WORLD_LIGHT_{D,N,T,C}I` | Brightness multiplier for the directional light color. Needs **Directional light** On |
| Sky red / green / blue | `WORLD_SKY_{D,N,T,C}{R,G,B}` | RGB color (`0`–`255`) of the sky dome and the ambient sky light entering outdoor areas |
| Sky intensity | `WORLD_SKY_{D,N,T,C}I` | Brightness multiplier for the sky color and outdoor sky ambient light |
| Total fog density | `WORLD_FOG_TOTAL_{D,N,T,C}I` | Overall thickness of atmospheric distance fog; higher values make distant terrain fade out sooner |
| Vertical fog density | `WORLD_FOG_VERTICAL_{D,N,T,C}I` | How quickly atmospheric fog thins with altitude; higher values keep fog closer to the ground and clearer high up |
| Star intensity | `WORLD_STAR_{D,N,T,C}I` | Brightness of the shader star field during that time state. Needs **Stars** On |

### Block Light Page

Controls the warm/cool tint and brightness of artificial block light sources (torches, lanterns, glowstone, lamps) across all dimensions.

| UI label | Setting | What it does |
|---|---|---|
| Block light red | `BLOCKLIGHT_R` | Red channel (`0`–`255`) of artificial block light |
| Block light green | `BLOCKLIGHT_G` | Green channel (`0`–`255`) of artificial block light |
| Block light blue | `BLOCKLIGHT_B` | Blue channel (`0`–`255`) of artificial block light |
| Block light intensity | `BLOCKLIGHT_I` | Overall brightness multiplier for artificial block light |

---

## Developers

This section documents source-side constants that do not appear in the shader menu.

### Per-Dimension Source Identifiers

All 59 per-dimension flags and sliders are exposed in the menu; only `WORLD_ID` and `WORLD_PREFIX` remain source-level identifiers inside each `world.glsl` (see [DIMENSION.md](DIMENSION.md)). The Dimensional Doors world files are credited to Kawwabi.

### Shadow Sampling Constants

`shaders/lib/lighting/shdSampleVar.glsl` defines the shadow menu settings (under [Shadow Map and Light Path](#shadow-map-and-light-path)) alongside these internal constants:

| Constant | Value | Status |
|---|---:|---|
| `shadowHardwareFiltering` | `true` | Internal constant |
| `shadowDistanceRenderMul` | `1.0` | Fixed internal constant |
| `entityShadowDistanceMul` | `0.5` | Internal constant; entity shadows use half the shadow distance |
| `shadowMapPixelSize` | Derived | Reciprocal of `shadowMapResolution` |
| `shadowDistanceInv` | Derived | Reciprocal of `shadowDistance` |

### Other Internal Constants

| Constant | Value | Meaning |
|---|---:|---|
| `ALPHA_THRESHOLD` | `0.1` | Manual alpha-test cutoff used by gbuffer and shadow programs (`alphaTest` is disabled in `shaders.properties`) |

### Physics Mod Constants

`PHYSICS_OCEAN_SUPPORT` is enabled in `shaders/lib/settings.glsl`. These source constants drive the Physics Mod ocean shaders and are not exposed in the menu:

| Constant | Default | Meaning |
|---|---:|---|
| `PHYSICS_ITERATIONS_OFFSET` | `13` | Wave iteration offset |
| `PHYSICS_DRAG_MULT` | `0.048` | Wave position drag |
| `PHYSICS_XZ_SCALE` | `0.035` | Horizontal coordinate scale |
| `PHYSICS_TIME_MULTIPLICATOR` | `0.45` | Simulation time scaling |
| `PHYSICS_W_DETAIL` | `0.75` | Wave detail weighting |
| `PHYSICS_FREQUENCY` | `6.0` | Base wave frequency |
| `PHYSICS_SPEED` | `2.0` | Base wave speed |
| `PHYSICS_WEIGHT` | `0.8` | Wave contribution weight |
| `PHYSICS_FREQUENCY_MULT` | `1.18` | Frequency multiplier per iteration |
| `PHYSICS_SPEED_MULT` | `1.07` | Speed multiplier per iteration |
| `PHYSICS_ITER_INC` | `12.0` | Iteration increment |
| `PHYSICS_NORMAL_STRENGTH` | `0.6` | Ocean normal strength |

### Derived Values

Computed in `shaders/lib/settings.glsl` from menu settings rather than exposed independently: `blockLightColor`, `cloudDepthInverse`, `cloudCenterDepth`, `cloudHeight` (`195.0 + cloudCenterDepth`), `sunMoonIntensitySqrd`, `skyBoxIntensitySqrd`, `worldCurvatureInv`, and `waterTileSizeInv`.

### Source Map

| File | Settings responsibility |
|---|---|
| `shaders/lib/settings.glsl` | Shared feature toggles, numeric settings, derived constants, and Physics Mod constants |
| `shaders/shaders.properties` | Menu registration, profiles, slider lists, render-target sizes, program enable rules, custom uniforms |
| `shaders/lang/en_US.lang` | Exact English names, descriptions, and enum labels shown to players |
| `shaders/lib/lighting/shdSampleVar.glsl` | Shadow-map settings and derived shadow values |
| `shaders/world-X/world.glsl` | Per-dimension options; see [DIMENSION.md](DIMENSION.md) |
| `shaders/lib/dimension/` | World resolver and sky, light, fog, and star adapters |