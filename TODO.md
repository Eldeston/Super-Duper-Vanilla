# TO DO (for Eldeston)
Notes for pending features/bug fixes to be implemented categorized by importance.

## PENDING

### Pipeline & Optimization
* [ ] Rebuild pipeline and include visualization (high priority)
* [ ] Go for true hybrid deferred: full forward transparents, full deferred solids (high priority)
* [ ] Split solid vs. cutout terrain (`gbuffers_terrain_solid` / `gbuffers_terrain_cutout`) to restore hardware Early-Z on solid blocks (high priority, confirm with profiler)
* [ ] Half-res raytracers for SSR and SSGI (medium priority)
* [ ] Half-res SSAO with depth-aware upsample (medium priority, confirm with profiler)
* [ ] Consolidate full-res post passes (e.g., fold `composite12` bloom apply into `composite14`) to cut full-res read/write bandwidth (medium priority, confirm with profiler)
* [ ] Find a way to make translucent detection more dynamic (medium priority)

### Code Cleanup
* [ ] Format the goodness knows how much nesting I used in my code because BROTHA EWWHH (maximum priority)
* [ ] Refactor uniform usage and remove unecessary ones (medium priority)

### Lighting & Shadows
* [ ] Make `shadow_solid` a `discard`-free, depth-only pass to restore Early-Z and hardware depth-only rasterization (high priority, confirm with profiler)
* [ ] Create a custom shadow model view (low priority)
* [ ] Evaluate a cheaper shadow distortion shape, `smoothMax` uses `exp2` per fragment and per volumetric step (low priority, affects shadow quality)

### Materials & PBR
* [ ] Separate iPBR for specific gbuffers (medium priority)
* [ ] Add more iPBR blocks and entities (medium priority)

### Atmospherics & World
* [ ] Optimize day and night transition calculations (medium priority)
* [ ] Half-res voxel clouds with depth-aware upsample (medium priority, confirm with profiler)
* [ ] Add Aether intensity option (low priority)

### Post-Processing & UI
* [ ] Reduce bloom upsample texture fetches in `composite11` (currently 40 taps/half-res pixel via 8-tap tent × 5 tiles) with progressive/Kawase or 4-tap upsampling (medium priority, confirm with profiler)
* [ ] Optimize DOF calculations with noise (low priority)

### Mods & Dimensions
* [ ] Add Vivecraft support (medium priority)
* [ ] Research more dimension properties for better modded support (low priority)
* [ ] Consider Space mod support (low priority)

## CURRENT

### Pipeline & Optimization
* [ ] Implement bit packing for optimization

### Lighting & Shadows
* [ ] Find a way to separate sky light and terrain light, or implement a void sky property with permanent terrain light

### Materials & PBR
* [ ] Refactor parallax occlusion mapping
* [ ] Improve albedo calculation, separating it from getPBR()
* [ ] Improve water absorption (low priority)

### Atmospherics & World
* [ ] Improve fog calculation and settings (medium priority)
* [ ] Change cloud texture

### Post-Processing & UI
* [ ] Improve tonemapping (medium priority)
* [ ] Improve shader menu UI
    * [ ] General UI, organizing by usage
    * [ ] More iPBR options, enabling specific block families, or enabling new properties like emissive ores
    * [x] World config UI, improving expandability

### Mods & Dimensions
* [ ] Improve Distant Horizons depth

## DONE

### Pipeline & Optimization
* [x] Abandon Optifine support (high priority)
* [x] Optimize alpha testing (high priority)
* [x] Fix hand bobbing not working

### Lighting & Shadows
* [x] Improve subsurface scattering
* [x] Improve shadow filtering
* [x] Rebalance block light range for gameplay
* [x] Fix dragon death beam (medium priority) ?

### Materials & PBR
* [x] Optimize block ids in block.properties (medium priority)
* [x] Implement portal depth for Nether and End

### Atmospherics & World
* [x] Replace skybox clouds completely with voxelized clouds
* [x] Implement square style sun/moon
* [x] Fix gbuffers_skytextured (medium priority)
* [x] Fix missing vanilla fog mode implementations
* [x] Consider early linear color conversion to improve day cycle transition
* [x] Make aether available in no light environments by using fog instead (through vanilla or custom)
* [x] Improve world properties calculation

### Post-Processing & UI
* [x] Fix FXAA, it was broken the whole time (high priority)

### Mods & Dimensions
* [x] Implement Voxy support
* [x] Finish programming dh_generic (medium priority)

### Documentation
* [x] Improve documentation (high priority)
* [x] Update IPBR.md after the iPBR redesign
* [x] Docs overhaul: DIMENSION.md and IPBR.md added, SETTINGS, FEATURES, PROGRAMS, ARCHITECTURE, OPTIMIZATION, and DOCUMENTATION updated for the per-dimension system