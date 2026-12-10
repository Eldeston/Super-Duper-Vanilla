# Super Duper Vanilla — Developer Tools

Zero-dependency **Node.js** utilities designed for Super Duper Vanilla *and* portable to any other Iris shaderpack (via [`tools/pack.config.json`](pack.config.json) or CLI flags). Run directly from the repository root with no external packages or AI agent required.

## Quick Commands

| Task | Command |
|---|---|
| **Start live verification & watch server** (auto-scans on save + live web dashboard at `http://127.0.0.1:4747`) | `node tools/dev-server.mjs` *(options: `--port 4747`, `--no-docs`, `--no-http`, `--once`)* |
| Validate entire shaderpack, `#if/#endif`, IDs, `en_US.lang`, & docs | `node tools/validate-pack.mjs` *(options: `--no-docs`, `--docs-only`, `--json`)* |
| **Insert 2 passes at beginning** (shifts `composite..14` → `composite2..16`) | `node tools/shift-programs.mjs --stage composite --at 0 --count 2 --create` *(add `--apply`)* |
| **Insert 2 passes in middle** (shifts `composite4..14` → `composite6..16`) | `node tools/shift-programs.mjs --stage composite --at 4 --count 2 --create` *(add `--apply`)* |
| **Append 2 passes at end** (`composite15`, `composite16`) | `node tools/shift-programs.mjs --stage composite --at end --count 2 --create` *(add `--apply`)* |
| **Shift a range backward** (close a gap, e.g. `composite6..14` → `composite5..13`) | `node tools/shift-programs.mjs --stage composite --from 6 --by -1` *(add `--apply`)* |
| **Create any vanilla, compute, or modded program** (fully extensible; see `--list-presets`) | `node tools/create-program.mjs <name> [--preset <p>] [--stages vsh,fsh\|glsl\|csh\|json] [--no-version] [--root] [--subdir modded/foo] [--define A,B] [--template <kind\|file>] [--entry "void hook()"]` *(add `--apply`)* |
| **Create a niche custom-mod shader on the fly** (no config edit needed) | `node tools/create-program.mjs mymod_pass --subdir modded/mymod --stages glsl --no-version --define MY_MOD --entry "void myMod_emit(inout vec4 c)" --rendertargets 0,1,2,3` *(add `--apply`)* |
| **Promote & mirror** a new program from one dimension folder → `main/` + all worlds | `node tools/sync-worlds.mjs --promote <programName>` *(or `--mirror` for auto-detect; add `--apply`)* |
| **Create new dimension support** (or promote an existing mapped dim like Undergarden) | `node tools/sync-worlds.mjs --add-dimension world-5 --id -5 --prefix WORLDn5 --name "Undergarden" --dim-ids "undergarden:undergarden" --from world-1 --move-dim-ids` *(add `--apply`)* |
| **Move / renumber a dimension** (updates folder, `world.glsl`, props, lang; blocks collisions) | `node tools/sync-worlds.mjs --move-dimension world2 --to world-5` *(add `--apply`)* |
| **Delete a dimension** (blocks `world0`/`world999` unless `--force`; optional ID reassignment) | `node tools/sync-worlds.mjs --delete-dimension world-5 --reassign-dim-ids world-1` *(add `--apply`)* |
| **Inspect / find gaps in `block.properties` or `entity.properties`** | `node tools/shift-ids.mjs --list --range 12500..12530` / `--find-gap 12500..12530 --count 2` *(add `--type entity` for entities)* |
| **Shift or insert a block/entity ID in-between** (+ atomic GLSL rewrite & boundary check) | `node tools/shift-ids.mjs --at 12505 --count 1 --to 12599 --create "minecraft:copper_bulb" --comment "Copper bulb"` *(add `--apply`)* |
| Check / sync wrapper parity across all `world*/` folders (incl. mod wrappers) | `node tools/sync-worlds.mjs --check` / `--apply` |
| Audit all per-dimension options across GLSL/props/lang (auto-discovers worlds) | `node tools/sync-dim-options.mjs --audit` |
| Scaffold snippets for adding a new per-dimension option | `node tools/sync-dim-options.mjs --scaffold-option MY_FLAG --default 0 --range "0 1" --label "My flag" --comment "Enables my flag in {dim}."` |
| Dry-run / build release `.zip` | `node tools/package-release.mjs --dry-run` / `--release` |

## Live Verification Server (`tools/dev-server.mjs`)

Run `node tools/dev-server.mjs` in a terminal while editing shaders or docs:

- **Active Watcher**: Recursively watches `shaders/`, `.docs/`, `DOCUMENTATION.md`, `CONTRIBUTION.md`, and `tools/pack.config.json` with a 200ms debounce so multi-file edits (like `shift-programs.mjs --apply`) trigger a single clean scan.
- **Full Verification on Every Save**: Re-runs all 7 validation suites in-process (`#include` + `.json` includes + GLSL `#if/#endif` balance, dimension wrapper parity + `dimension.properties`, per-dimension options, block/entity ID safety, pipeline/buffer contracts, `en_US.lang` parity + color tags, and docs/SVG).
- **Live Offline Dashboard**: Open `http://127.0.0.1:4747` for real-time updates over Server-Sent Events (`/events`), filterable errors/warnings, scan history, one-click re-scan (`POST /api/scan`), and JSON status (`GET /api/status`). Pass `--no-http` for pure terminal watch mode or `--no-docs` for shader-only scans.

## Extending for Any Mod or Another Shaderpack

Copy `tools/` into any Iris shaderpack and edit [`tools/pack.config.json`](pack.config.json) (or delete `pack.config.json` to auto-detect your `shaders/` layout and GLSL `#version`):

- **`layout`**: `"wrapper-main"` (SDV style: `world*/<pass>.<ext>` wrapping `main/<pass>.glsl`) or `"flat"` (standard Iris packs with shaders directly in `shaders/` or `shaders/world*/`).
- **`glslVersion`**: Any GLSL version/profile (`"330 compatibility"`, `"430 compatibility"`, `"460 core"`, etc.), also overridable per command with `--glsl "..."`.
- **`programPresets` + `extraWrapperExts`**: Data-driven mod/stage rules in `pack.config.json` — add any mod family (`match` regex, `stages`, `omitVersion`, `rootLevel`, `mainSubdir`, `template` kind or custom template file path, `entryPoint`, `defines`, `rendertargets`, `reminder`) with zero JS changes. Any niche mod can also be scaffolded on the fly via CLI flags (`--stages`, `--no-version`, `--root`, `--subdir`, `--define`, `--template`, `--entry`) without touching `pack.config.json`.
- **Built-in OpenGL/Iris spec rules**: Automatically enforces documented requirements (`gbuffers_line` → `core` profile, `.csh`/`.comp` compute → GLSL `>= 430`, `.tcs`/`.tes` → GLSL `>= 400`). Pass `--force-glsl` to bypass overrides when testing.
- **Safety**: `shift-programs.mjs`, `shift-ids.mjs`, `create-program.mjs`, and `sync-worlds.mjs` run in **dry-run mode by default** and never touch disk without `--apply`.

## Attribution & Notes on Reference Scripts

These tools were inspired by shader development scripts generously shared by **Luna5ama**, adapted to a single zero-dependency Node.js runtime tailored to Super Duper Vanilla's platform targets:

- **[`Luna5ama/shadesmith`](https://github.com/Luna5ama/shadesmith)**: Compiles Iris shaders via `clang` + `glslang` + `spirv-opt` + `spirv-cross` into **GLSL 4.60** and derives Textile virtual texture lifetimes (requires Java 21 + native SPIR-V toolchain). SDV targets **GLSL 3.30 compatibility** (for Apple M1/macOS and older drivers) with a static 8-lane color bus, so SPIR-V 4.60 lowering is incompatible out of the box. SDV adopts Shadesmith's *contract validation* (`validate-pack.mjs` / `dev-server.mjs`) and *clean release zip packaging* (`package-release.mjs`).
- **[`Luna5ama/Alpha-Piscium` — `scripts/programs.main.kts`](https://github.com/Luna5ama/Alpha-Piscium/blob/main/scripts/programs.main.kts)**: Generates `.csh` compute shader wrappers and `program.*.enabled` blocks. SDV adopts this concept into `shift-programs.mjs`, `create-program.mjs`, and `sync-worlds.mjs`, extended for SDV's multi-dimension wrapper layout, flat Iris packs, arbitrary mod presets, and any GLSL version.
- **[`Luna5ama/Alpha-Piscium` — `scripts/options.main.kts`](https://github.com/Luna5ama/Alpha-Piscium/blob/main/scripts/options.main.kts)**: Single-source Kotlin DSL that generates `shaders.properties`, `Options.glsl`, and `.lang` files. For SDV `1.3.9.x`, `sync-dim-options.mjs` audits and scaffolds the per-dimension option matrix without replacing hand-edited `shaders.properties` and `en_US.lang`. If SDV `1.4.0` restructures the shader menu, Luna5ama's single-source DSL pattern is a strong candidate to adopt then.