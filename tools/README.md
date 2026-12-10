# Shader Dev & Community Toolkit (`tools/`)

Zero-dependency, **pack-agnostic Node.js** toolkit for building, validating, translating, and packaging Iris shaderpacks — originally built around Super Duper Vanilla's multi-dimension `wrapper-main` architecture and completely standalone for brand-new or existing shaderpacks (configured via [`tools/pack.config.json`](pack.config.json)). Run directly from the repository root with no external packages or AI agent required.

## Developer Workflow Guide

Every mutating tool runs in **dry-run mode by default** — review its planned changes first, then re-run with `--apply` (or run directly from the browser dashboard's **Tools & Commands** tab). If an applied change looks unfavorable, roll back cleanly via Git (`git restore .` / `git clean -fd`).

### 1. Start a Session
Open a terminal at the repo root and launch the live watcher so every save is verified automatically:
```powershell
node tools/dev-server.mjs            # live terminal log + browser dashboard at http://127.0.0.1:4747
node tools/dev-server.mjs --no-http  # terminal-only watch mode (add --no-docs for shader-only scans)
```
The dashboard includes three live views: **Dashboard** (Pack Health, Pipeline & Menus, Translation Summary, live diagnostics, and scan history), **Tools & Commands** (dry-run/apply forms across Programs, Dimensions, Block & Entity IDs, and Release & Audits, paired with a persistent Live Terminal Log), and **Translator UI** (side-by-side localization studio with Overworld-authoritative dimension patching and interactive **Iris Menu Preview**). Press **`Ctrl+C`** in that terminal when you're done to stop the server cleanly.

### 2. Add, Shift, or Mirror Shader Programs
- **Insert or shift numbered passes** (`composite`, `deferred`, `prepare`, `begin`, `setup`, `shadowcomp`):
  ```powershell
  node tools/shift-programs.mjs --stage composite --at 4 --count 2 --create   # preview
  node tools/shift-programs.mjs --stage composite --at 4 --count 2 --create --apply
  ```
- **Scaffold any vanilla, compute, or modded program** (`--kind gbuffer|deferred|shadow|compute|custom`; check `node tools/create-program.mjs --list-presets` first):
  - Numbered deferred/composite stages automatically emit integer pass defines (`#define COMPOSITE 15`, `#define DEFERRED 1`); gbuffer/shadow passes emit `GBUFFERS`/`SHADOW` or curated mod properties (`DH_GBUFFERS`, `VOXY_GBUFFERS`, `CLRWL_GBUFFERS`, `PHYSICS_GBUFFERS`). Extra properties accept bare flags or `KEY=VALUE` pairs.
  ```powershell
  node tools/create-program.mjs mymod_pass --kind gbuffer --subdir modded/mymod --define WATER,STAGE=2 --apply
  ```
- **Prototype in one world, then promote everywhere**: Create/edit a program in one `world*/` folder, then run `node tools/sync-worlds.mjs --promote <name> --apply` (or `--mirror --apply`) to extract `shaders/main/<name>.glsl` and mirror wrappers across all dimension folders.

### 3. Add, Move, or Delete Dimensions
- **Convention**: Underground/nether-like modded dimensions prefer negative IDs (`world-5`, `WORLDn5`, `DIMn5`); overworld/sky dimensions use positive IDs (`world2`, `WORLD2`, `DIM2`).
- **Promote an already-mapped dimension** (e.g. detaching Undergarden from `world-1`):
  ```powershell
  node tools/sync-worlds.mjs --add-dimension world-5 --id -5 --prefix WORLDn5 --name "Undergarden" --dim-ids "undergarden:undergarden" --from world-1 --move-dim-ids --apply
  ```
- **Move / renumber** (`--move-dimension world2 --to world-5 --apply`) or **delete** (`--delete-dimension world-5 --reassign-dim-ids world-1 --apply`). Collisions on folders, `WORLD_ID`, `WORLD_PREFIX`, `dimension.properties`, `shaders.properties`, or `en_US.lang` — and protected `world0`/`world999` — are blocked automatically.
- **Menu layout rules**: Every screen in `shaders/shaders.properties` must fit within **`2×8` (16 slots max, including `<empty>`)** or Iris breaks layout. In `screen.CONFIGURATION`, keep `[DIM999]` (Wildcard) and `[BLOCK_LIGHT_COLOR]` pinned on the final row, separated from the main dimension buttons by `<empty> <empty>` (maintained automatically by `sync-worlds.mjs` and checked by `validate-pack.mjs`).
- Review any `en_US.lang` `[NOTE]` reminders printed by the tool (e.g. removing old dimension mentions from `screen.DIMn1.comment`) and verify parity with `node tools/sync-dim-options.mjs --audit`.

### 4. Add, Shift, or Delete Block / Entity IDs (`iPBR`)
1. Find an open slot first: `node tools/shift-ids.mjs --find-gap 12500..12599 --count 1` *(skips IDs used in either `block.properties` or `entity.properties`; add `--type entity` for entities)*.
2. Insert in-between (shifts higher IDs atomically in `.properties` and GLSL, staying `<= 32767` and blocking cross-file `block`/`entity` clashes, duplicate entries, and `#tag`s inside complex `12600..13399` IDs):
   ```powershell
   node tools/shift-ids.mjs --at 12505 --count 1 --to 12599 --create "minecraft:copper_bulb" --comment "Copper bulb" --apply
   ```
3. Delete an unused ID safely: `node tools/shift-ids.mjs --delete 12521` *(blocks automatically if any GLSL shader still references it unless `--force` is passed)*.
4. Always inspect any `[RANGE-CHECK]` warnings (inequality boundaries like `id <= 10800` in GLSL) and update `.docs/IPBR.md` when IDs move.

### 5. Translate & Maintain Localizations (`shaders/lang/`)
- **Browser UI (easiest)**: Run `node tools/dev-server.mjs`, open `http://127.0.0.1:4747`, and switch to **Translator UI** for side-by-side editing with live Minecraft `§` color previews, instant color-tag validation, exact key-family focus, and an interactive **Iris Menu Preview** (working sliders, toggles, profiles, EN fallback, and fixed line-by-line tooltips).
  - **Overworld (`DIM0`) is authoritative**: Cloned options across all other dimensions are hidden by default (or locked read-only when revealed) so you translate the 59 dimension options once in Overworld plus each dimension's own name & description, then click **Patch All Dims** to sync every other dimension automatically.
- **CLI workflow (`tools/sync-lang.mjs`)**:
  1. Check coverage, format versions, and `§` color-tag errors across all locales:
     ```powershell
     node tools/sync-lang.mjs --status
     node tools/sync-lang.mjs --check zh_CN --list-missing --list-obsolete
     ```
  2. Start a new language (`--init es_ES --apply`) or upgrade/sync an outdated locale (`--sync zh_CN --apply` or `--auto-upgrade zh_CN --apply`). Schema upgrades automatically stamp format subversions: `vX.Y.Z.i` (incomplete), `vX.Y.Z.b` (100% keys present, formatting/color issues remain), or `vX.Y.Z` (100% complete & clean).
  3. Propagate translated Overworld (`DIM0`) options/values/sub-screens across all other dimensions in one command (`--sync-dims zh_CN --apply`), preserving each dimension's own top-level name and description.
  4. Prefer translating offline? Export only missing keys (`--sync zh_CN --export-missing missing.lang --apply`), translate them, then merge back (`--merge missing.lang --into zh_CN --apply`).
  5. Finish with `node tools/sync-lang.mjs --check <locale>` (0 missing, 0 color mismatches, clean `vX.Y.Z` format) and add your name to [TRANSLATORS.md](../TRANSLATORS.md).

### 6. Pre-Commit, Docs Sync, & Release
1. Run `node tools/validate-pack.mjs` and confirm **0 errors** (verifies `#include`, `#if/#endif` balance, no `#elif` in `.properties`, no `#ifdef WORLD_<FLAG>`, no prefixed `WORLD*` in shared GLSL, `gbuffers_line` core profile, wrapper parity, dimension options, cross-file block/entity ID uniqueness, buffer contracts, `<= 2×8` menu screens + BFS reachability + `CONFIGURATION` footer, `en_US.lang` parity/stale keys/color tags, and `.docs/` links/SVG).
2. Test in-game in Iris across affected profiles, settings, and dimensions (see [CONTRIBUTION.md](../CONTRIBUTION.md)).
3. Update affected docs under `.docs/`, `DOCUMENTATION.md`, and `shaders/lang/en_US.lang` (no trailing EOF newlines).
4. Package a clean release `.zip` (optionally renaming the output archive with `--name` / `--version` / `--no-version`):
   ```powershell
   node tools/package-release.mjs --dry-run --release
   node tools/package-release.mjs --release [--name "Custom Pack Name"] [--version v1.4.0]
   ```

## Quick Commands

| Task | Command |
|---|---|
| **Start live verification & watch server** (auto-scans on save + live web dashboard at `http://127.0.0.1:4747`) | `node tools/dev-server.mjs` *(options: `--port 4747`, `--no-docs`, `--no-http`, `--once`)* |
| **Initialize `pack.config.json` or scaffold a brand-new shaderpack** (`wrapper-main` or `flat`) | `node tools/init-pack.mjs [--scaffold --layout wrapper-main --name "My Shader"]` *(add `--apply`)* |
| Validate entire shaderpack, `#if/#endif`, IDs, `en_US.lang`, & docs | `node tools/validate-pack.mjs` *(options: `--no-docs`, `--docs-only`, `--json`)* |
| **Insert 2 passes at beginning** (shifts `composite..14` → `composite2..16`) | `node tools/shift-programs.mjs --stage composite --at 0 --count 2 --create` *(add `--apply`)* |
| **Insert 2 passes in middle** (shifts `composite4..14` → `composite6..16`) | `node tools/shift-programs.mjs --stage composite --at 4 --count 2 --create` *(add `--apply`)* |
| **Append 2 passes at end** (`composite15`, `composite16`) | `node tools/shift-programs.mjs --stage composite --at end --count 2 --create` *(add `--apply`)* |
| **Shift a range backward** (close a gap, e.g. `composite6..14` → `composite5..13`) | `node tools/shift-programs.mjs --stage composite --from 6 --by -1` *(add `--apply`)* |
| **Create any vanilla, compute, or modded program** (`--kind gbuffer\|deferred\|shadow\|compute\|custom`) | `node tools/create-program.mjs <name> [--kind gbuffer\|deferred\|shadow] [--preset <p>] [--stages vsh,fsh\|glsl\|csh\|json] [--define P1,P2=N] [--no-version] [--root] [--subdir modded/foo]` *(add `--apply`)* |
| **Create a niche custom-mod shader on the fly** (no config edit needed) | `node tools/create-program.mjs mymod_pass --subdir modded/mymod --stages glsl --no-version --define MY_MOD --entry "void myMod_emit(inout vec4 c)" --rendertargets 0,1,2,3` *(add `--apply`)* |
| **Promote & mirror** a new program from one dimension folder → `main/` + all worlds | `node tools/sync-worlds.mjs --promote <programName>` *(or `--mirror` for auto-detect; add `--apply`)* |
| **Create new dimension support** (or promote an existing mapped dim like Undergarden) | `node tools/sync-worlds.mjs --add-dimension world-5 --id -5 --prefix WORLDn5 --name "Undergarden" --dim-ids "undergarden:undergarden" --from world-1 --move-dim-ids` *(add `--apply`)* |
| **Move / renumber a dimension** (updates folder, `world.glsl`, props, lang; blocks collisions) | `node tools/sync-worlds.mjs --move-dimension world2 --to world-5` *(add `--apply`)* |
| **Delete a dimension** (blocks `world0`/`world999` unless `--force`; optional ID reassignment) | `node tools/sync-worlds.mjs --delete-dimension world-5 --reassign-dim-ids world-1` *(add `--apply`)* |
| **Inspect / find gaps in `block.properties` or `entity.properties`** | `node tools/shift-ids.mjs --list --range 12500..12530` / `--find-gap 12500..12530 --count 2` *(add `--type entity` for entities)* |
| **Shift, insert, or delete a block/entity ID** (+ atomic GLSL rewrite & deletion guard) | `node tools/shift-ids.mjs --at 12505 --count 1 --to 12599 --create "minecraft:copper_bulb"` / `--delete 12521` *(add `--apply`)* |
| Check / sync wrapper parity across all `world*/` folders (incl. mod wrappers) | `node tools/sync-worlds.mjs --check` / `--apply` |
| Audit all per-dimension options across GLSL/props/lang (auto-discovers worlds) | `node tools/sync-dim-options.mjs --audit` |
| Scaffold snippets for adding a new per-dimension option | `node tools/sync-dim-options.mjs --scaffold-option MY_FLAG --default 0 --range "0 1" --label "My flag" --comment "Enables my flag in {dim}."` |
| **Translator status & QA check** (coverage, format version, missing/obsolete keys, `§` color tags) | `node tools/sync-lang.mjs --status` / `--check <locale\|all> --list-missing` |
| **Scaffold / sync / export-merge a translation** (non-destructive; keeps existing translations) | `node tools/sync-lang.mjs --init <ll_CC>` / `--sync <locale>` / `--merge <file> --into <locale>` *(add `--apply`)* |
| **Clone / patch per-dimension translations** (`DIM0` Overworld authoritative → all dims) | `node tools/sync-lang.mjs --sync-dims <locale\|all> [--from DIM0]` *(add `--apply`)* |
| Dry-run / build release `.zip` (optional custom name & version) | `node tools/package-release.mjs --dry-run` / `--release [--name "My Pack"] [--version v1.4.0]` |

## Live Verification Server (`tools/dev-server.mjs`)

Run `node tools/dev-server.mjs` in a terminal while editing shaders or docs:

- **Active Watcher**: Recursively watches `shaders/`, `.docs/`, `DOCUMENTATION.md`, `CONTRIBUTION.md`, and `tools/pack.config.json` with a 200ms debounce so multi-file edits (like `shift-programs.mjs --apply`) trigger a single clean scan.
- **Full Verification on Every Save**: Re-runs all 7 validation suites in-process (`#include` + `.json` includes + GLSL `#if/#endif` balance, dimension wrapper parity + `dimension.properties`, per-dimension options, block/entity ID safety, pipeline/buffer contracts, `en_US.lang` parity + color tags, and docs/SVG).
- **Live Offline Dashboard + Built-in Command Runner & Translator UI**: Open `http://127.0.0.1:4747` for real-time SSE diagnostics (`/events`), the **Tools & Commands** tab (`POST /api/run`, allowlisted to `tools/*.mjs`, no shell), and the interactive **Translator UI** (`GET /api/lang/list`, `GET /api/lang/entries`, `POST /api/lang/save`) with side-by-side editing, live Minecraft `§` color previews, and instant color-tag validation. Pass `--no-http` for pure terminal watch mode or `--no-docs` for shader-only scans.

## Extending for Any Mod or Another Shaderpack

Copy `tools/` into any fresh or existing Iris shaderpack and run **`node tools/init-pack.mjs`** (`--apply` to write [`tools/pack.config.json`](pack.config.json), or add `--scaffold` for a brand-new empty pack to also generate starter `shaders/` files):

- **`layout`**: `"wrapper-main"` (SDV style: `world*/<pass>.<ext>` wrapping `main/<pass>.glsl`) or `"flat"` (standard Iris packs with shaders directly in `shaders/` or `shaders/world*/`).
- **`glslVersion`**: Any GLSL version/profile (`"330 compatibility"`, `"430 compatibility"`, `"460 core"`, etc.), also overridable per command with `--glsl "..."`.
- **`programPresets` + `extraWrapperExts`**: Data-driven mod/stage rules in `pack.config.json` — add any mod family (`match` regex, `stages`, `omitVersion`, `rootLevel`, `mainSubdir`, `template` kind or custom template file path, `entryPoint`, `defines`, `rendertargets`, `reminder`) with zero JS changes. Any niche mod can also be scaffolded on the fly via CLI flags (`--stages`, `--no-version`, `--root`, `--subdir`, `--define`, `--template`, `--entry`) without touching `pack.config.json`.
- **Built-in OpenGL/Iris spec rules**: Automatically enforces documented requirements (`gbuffers_line` → `core` profile, `.csh`/`.comp` compute → GLSL `>= 430`, `.tcs`/`.tes` → GLSL `>= 400`). Pass `--force-glsl` to bypass overrides when testing.
- **Safety**: `shift-programs.mjs`, `shift-ids.mjs`, `create-program.mjs`, `sync-worlds.mjs`, and `sync-lang.mjs` run in **dry-run mode by default** and never touch disk without `--apply`.

## Safety Guards & Rare Edge Cases

The toolkit enforces automated guards for common structural hazards, and documents the few cases that still need developer care:

- **Concurrent tool execution (guarded)**: `dev-server.mjs` serializes `/api/run` with an active-command lock so double-clicking **Apply** or triggering overlapping scripts cannot race on `shaders.properties` or `world*/`.
- **Network exposure (guarded)**: `dev-server.mjs` binds strictly to loopback (`127.0.0.1`) and refuses non-loopback `--host` values unless `--allow-remote` is explicitly passed.
- **External `.lang` edit conflicts & format subversions (guarded)**: Translator UI checks file `mtimeMs` before saving and prompts on conflict if the file changed externally on disk. Overworld (`DIM0`) is enforced server-side as authoritative for shared dimension options/values/sub-screens; out-of-sync dimensions are detected automatically and fixed in one click via **Patch All Dims**. Whenever `--sync`, `--auto-upgrade`, `--sync-dims`, `--merge`, or Translator UI upgrades an outdated locale to the latest `en_US.lang` schema, it automatically stamps the language format subversion: `vX.Y.Z` (100% complete & clean), `vX.Y.Z.b` (100% complete with formatting/color inconsistencies), or `vX.Y.Z.i` (schema upgraded & obsolete keys cleaned, translation incomplete).
- **Menu reorganization & orphaned screens (guarded)**: `validate-pack.mjs` enforces the `2×8` (`<= 16` slots) Iris cap, verifies every `[SUB]` target exists in `shaders.properties` and `en_US.lang`, flags duplicate `[SUB]` links, and runs a BFS reachability check from root `screen` so moving screens into sub-groups never leaves an orphaned/unlinked screen behind.
- **Stray files in release `.zip` (guarded)**: `package-release.mjs` blocks packaging if temporary/backup files (`*.bak`, `*.tmp`, `*.orig`, `*.swp`, `*~`) exist inside `shaders/` (unless `--force` is passed) and warns about untracked files in `shaders/`.
- **Dirty Git tree before destructive `--apply` (manual care)**: Commit or stash before large `shift-programs.mjs`, `shift-ids.mjs`, or `sync-worlds.mjs --delete-dimension` runs so `git checkout` reverts only the tool run.
- **Buffer-reuse boundaries & macro IDs (manual care)**: `shift-programs.mjs` cannot know if moving a pass across `composite8` breaks `colortex4`'s switch from volumetrics to bloom (see [`.docs/BUFFERS.md`](../.docs/BUFFERS.md)), and `shift-ids.mjs` rewrites literal numeric IDs in GLSL rather than custom `#define` aliases. Always inspect the dry-run diff first.

## Attribution & Notes on Reference Scripts

These tools were inspired by shader development scripts generously shared by **Luna5ama**, adapted to a single zero-dependency Node.js runtime tailored to Super Duper Vanilla's platform targets:

- **[`Luna5ama/shadesmith`](https://github.com/Luna5ama/shadesmith)**: Compiles Iris shaders via `clang` + `glslang` + `spirv-opt` + `spirv-cross` into **GLSL 4.60** and derives Textile virtual texture lifetimes (requires Java 21 + native SPIR-V toolchain). SDV targets **GLSL 3.30 compatibility** (for Apple M1/macOS and older drivers) with a static 8-lane color bus, so SPIR-V 4.60 lowering is incompatible out of the box. SDV adopts Shadesmith's *contract validation* (`validate-pack.mjs` / `dev-server.mjs`) and *clean release zip packaging* (`package-release.mjs`).
- **[`Luna5ama/Alpha-Piscium` — `scripts/programs.main.kts`](https://github.com/Luna5ama/Alpha-Piscium/blob/main/scripts/programs.main.kts)**: Generates `.csh` compute shader wrappers and `program.*.enabled` blocks. SDV adopts this concept into `shift-programs.mjs`, `create-program.mjs`, and `sync-worlds.mjs`, extended for SDV's multi-dimension wrapper layout, flat Iris packs, arbitrary mod presets, and any GLSL version.
- **[`Luna5ama/Alpha-Piscium` — `scripts/options.main.kts`](https://github.com/Luna5ama/Alpha-Piscium/blob/main/scripts/options.main.kts)**: Single-source Kotlin DSL that generates `shaders.properties`, `Options.glsl`, and `.lang` files. For SDV `1.3.9.x`, `sync-dim-options.mjs` audits and scaffolds the per-dimension option matrix without replacing hand-edited `shaders.properties` and `en_US.lang`. If SDV `1.4.0` restructures the shader menu, Luna5ama's single-source DSL pattern is a strong candidate to adopt then.