# TO DO (for Eldeston)
Notes for pending features/bug fixes to be implemented categorized by importance.

## PENDING
* [ ] Create a custom shadow model view (low priority)

* [ ] Find a way to make translucent detection more dynamic (medium priority)

* [ ] Rebuild pipeline and include visualization (high priority)

* [ ] Separate iPBR for specific gbuffers (medium priority)

* [ ] Optimize DOF calculations with noise (low priority)
* [ ] Optimize day and night transition calculations (medium priority)

* [ ] Refactor uniform usage and remove unecessary ones (medium priority)
* [ ] Format the goodness knows how much nesting I used in my code because BROTHA EWWHH (maximum priority)

* [ ] Evaluate a cheaper shadow distortion shape, smoothMax uses tanh per fragment and per volumetric step (low priority, affects shadow quality)

* [ ] Add Vivecraft support (medium priority)
* [ ] Add Aether intensity option (low priority)
* [ ] Go for true hybrid deferred: full forward transparents, full deferred solids (high priority)
* [ ] Add more iPBR blocks and entities (medium priority)
* [ ] Consider Space mod support (low priority)

* [ ] Half-res raytracers for SSR and SSGI (medium priority)
* [ ] Research more dimension properties for better modded support (low priority)

## CURRENT
* [ ] Implement bit packing for optimization
* [ ] Implement square style sun/moon

* [ ] Refactor parallax occlusion mapping
* [ ] Change cloud texture

* [ ] Improve fog calculation and settings (medium priority)
* [ ] Improve water absorption (low priority)
* [ ] Improve tonemapping (medium priority)
* [ ] Improve Distant Horizons depth
* [ ] Improve shader menu UI
    * [ ] General UI, organizing by usage
    * [ ] More iPBR options, enabling specific block families, or enabling new properties like emissive ores
    * [x] World config UI, improving expandability

* [ ] Find a way to separate sky light and terrain light, or implement a void sky property with permanent terrain light
* [ ] Improve albedo calculation, separating it from getPBR(), also improve parallax occlusion mapping

## DONE
* [x] Rebalance block light range for gameplay
* [x] Fix missing vanilla fog mode implementations
* [x] Consider early linear color conversion to improve day cycle transition
* [x] Make aether available in no light environments by using fog instead (through vanilla or custom)
* [x] Update IPBR.md after the iPBR redesign (low priority, blocked by the item above)
* [x] Docs overhaul: DIMENSION.md and IPBR.md added, SETTINGS, FEATURES, PROGRAMS, ARCHITECTURE, OPTIMIZATION, and DOCUMENTATION updated for the per-dimension system

* [x] Replace skybox clouds completely with voxelized clouds
* [x] Abandon Optifine support (high priority)
* [x] Fix hand bobbing not working
* [x] Implement Voxy support

* [x] Optimize alpha testing (high priority)
* [x] Fix gbuffers_skytextured (medium priority)
* [x] Optimize block ids in block.properties (medium priority)

* [x] Finish programming dh_generic (medium priority)
* [x] Fix dragon death beam (medium priority) ?
* [x] Fix FXAA, it was broken the whole time (high priority)

* [x] Implement portal depth for Nether and End
* [x] Improve documentation (high priority)
* [x] Improve world properties calculation
* [x] Improve subsurface scattering
* [x] Improve shadow filtering