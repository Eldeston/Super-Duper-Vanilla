# Mod Support

**Scope**: Compatibility matrix of mods supported, partially supported, or unsupported across iPBR, dimensions, and special effects  
**Related Docs**: [IPBR.md](IPBR.md) | [DIMENSION.md](DIMENSION.md) | [FEATURES.md](FEATURES.md) | [PROGRAMS.md](PROGRAMS.md)

---

## Contents

1. [Features](#features)
2. [Statuses](#statuses)
3. [Supported Mods](#supported-mods)
4. [Unsupported Mods](#unsupported-mods)

---

Every mod the shader attempts to support. Mods without a display name are shown by their namespace (the part before the colon in a block ID). A dash means the shader does nothing for that feature.

## Features

| Feature | Meaning |
|---|---|
| iPBR | The mod's blocks or entities have materials or vertex animations in `block.properties` or `entity.properties` (see [IPBR.md](IPBR.md)) |
| Dimension | The mod's dimension has its own look (see [DIMENSION.md](DIMENSION.md)) |
| Special effects | Advanced shader effects made for the mod, such as unique block effects or rendering integration |

## Statuses

| Status | Meaning |
|---|---|
| Supported | Implemented as intended |
| Incomplete | Partly implemented. For iPBR, the mod also has per pixel blocks (ores, torches, candles, light sources, redstone parts, sculk-like blocks and similar) that only get default materials |
| Incompatible | Does not work with the shader. A reason is given in the Unsupported table |

## Supported Mods

Integrations and the first mods supported by the shader come first. The rest are sorted from most to least supported, then alphabetically.

| Mod | iPBR | Dimension | Special effects |
|---|---|---|---|
| Dimensional Doors | Supported | Supported | Supported |
| Undergarden | Incomplete | Supported | — |
| Cobblemon Raid Dens | Supported | — | — |
| Distant Horizons | — | — | Supported |
| Voxy | — | — | Supported |
| Colorwheel | — | — | Supported |
| Physics Mod | — | — | Supported |
| Nuit | — | — | Incomplete |
| Farmer's Delight | Incomplete | — | — |
| Create | Incomplete | — | — |
| Twilight Forest | Incomplete | — | — |
| `absentbydesign` | Supported | — | — |
| `advancednetherite` | Supported | — | — |
| `adventurez` | Supported | — | — |
| `afc` | Supported | — | — |
| `ancient_aether` | Supported | — | — |
| `aquaculture` | Supported | — | — |
| `arts_and_crafts` | Supported | — | — |
| `atmospheric` | Supported | — | — |
| `automobility` | Supported | — | — |
| `autumnity` | Supported | — | — |
| `bakery` | Supported | — | — |
| `bedrockify` | Supported | — | — |
| `betterarcheology` | Supported | — | — |
| `biomemakeover` | Supported | — | — |
| `bloomingnature` | Supported | — | — |
| `blossom` | Supported | — | — |
| `blue_skies` | Supported | — | — |
| `botania` | Supported | — | — |
| `bountifulpears` | Supported | — | — |
| `braziliandelight` | Supported | — | — |
| `brewery` | Supported | — | — |
| `bushierflowers` | Supported | — | — |
| `buzzier_bees` | Supported | — | — |
| `caupona` | Supported | — | — |
| `chiselsandbits` | Supported | — | — |
| `conarm` | Supported | — | — |
| `corn_delight` | Supported | — | — |
| `create_bic_bit` | Supported | — | — |
| `create_enchantment_industry` | Supported | — | — |
| `createbigcannons` | Supported | — | — |
| `creategoggles` | Supported | — | — |
| `createutilities` | Supported | — | — |
| `creeperoverhaul` | Supported | — | — |
| `croptopia` | Supported | — | — |
| `culturaldelights` | Supported | — | — |
| `deadlyworld` | Supported | — | — |
| `deepnether` | Supported | — | — |
| `delightful` | Supported | — | — |
| `drg_flares` | Supported | — | — |
| `dt_sonicraft` | Supported | — | — |
| `dt_super_block_world` | Supported | — | — |
| `dtaether` | Supported | — | — |
| `dtalexsmobs` | Supported | — | — |
| `dtartsandcrafts` | Supported | — | — |
| `dtautumnity` | Supported | — | — |
| `dtbeachparty` | Supported | — | — |
| `dtbloomingnature` | Supported | — | — |
| `dtbop` | Supported | — | — |
| `dtbwg` | Supported | — | — |
| `dtcobblemon` | Supported | — | — |
| `dtcroptopia` | Supported | — | — |
| `dtecologics` | Supported | — | — |
| `dtfish_of_thieves` | Supported | — | — |
| `dthexcasting` | Supported | — | — |
| `dthexerei` | Supported | — | — |
| `dtmeadow` | Supported | — | — |
| `dtnatures_spirit` | Supported | — | — |
| `dtneapolitan` | Supported | — | — |
| `dtquark` | Supported | — | — |
| `dtru` | Supported | — | — |
| `dtslayersbeasts` | Supported | — | — |
| `dtterralith` | Supported | — | — |
| `dttfc` | Supported | — | — |
| `dtupgradeaquatic` | Supported | — | — |
| `dtvinery` | Supported | — | — |
| `dynamictreesplus` | Supported | — | — |
| `easyanvils` | Supported | — | — |
| `ecologics` | Supported | — | — |
| `enchanted-vertical-slabs` | Supported | — | — |
| `endermanoverhaul` | Supported | — | — |
| `enderzoology` | Supported | — | — |
| `enhancedcelestials` | Supported | — | — |
| `environmental` | Supported | — | — |
| `exdeorum` | Supported | — | — |
| `extractinator` | Supported | — | — |
| `farmersrespite` | Supported | — | — |
| `farmingforblockheads` | Supported | — | — |
| `festive_delight` | Supported | — | — |
| `framedblocks` | Supported | — | — |
| `friendsandfoes` | Supported | — | — |
| `frostiful` | Supported | — | — |
| `fruitsdelight` | Supported | — | — |
| `garnished` | Supported | — | — |
| `goodending` | Supported | — | — |
| `gravestones` | Supported | — | — |
| `grounded` | Supported | — | — |
| `growthcraft_apples` | Supported | — | — |
| `growthcraft_bamboo` | Supported | — | — |
| `growthcraft_bees` | Supported | — | — |
| `growthcraft_cellar` | Supported | — | — |
| `growthcraft_grapes` | Supported | — | — |
| `growthcraft_hops` | Supported | — | — |
| `hauntedharvest` | Supported | — | — |
| `healpgood` | Supported | — | — |
| `hexxitgear` | Supported | — | — |
| `hexxitworld` | Supported | — | — |
| `hybrid-aquatic` | Supported | — | — |
| `illagerinvasion` | Supported | — | — |
| `immersive_aircraft` | Supported | — | — |
| `improved_damage` | Supported | — | — |
| `ironchests` | Supported | — | — |
| `legendarysurvivaloverhaul` | Supported | — | — |
| `levelz` | Supported | — | — |
| `littletiles` | Supported | — | — |
| `mca` | Supported | — | — |
| `mcwfences` | Supported | — | — |
| `mcwholidays` | Supported | — | — |
| `mcwpaths` | Supported | — | — |
| `mcwroofs` | Supported | — | — |
| `mcwstairs` | Supported | — | — |
| `mcwwindows` | Supported | — | — |
| `miners_delight` | Supported | — | — |
| `mna` | Supported | — | — |
| `moreconcrete` | Supported | — | — |
| `mutantmonsters` | Supported | — | — |
| `naturalist` | Supported | — | — |
| `neapolitan` | Supported | — | — |
| `nyx` | Supported | — | — |
| `openblocks` | Supported | — | — |
| `ore_creeper` | Supported | — | — |
| `origins` | Supported | — | — |
| `pamhc2crops` | Supported | — | — |
| `pamhc2trees` | Supported | — | — |
| `playerplates` | Supported | — | — |
| `productivetrees` | Supported | — | — |
| `projectvibrantjourneys` | Supported | — | — |
| `puremashtweaks` | Supported | — | — |
| `railways` | Supported | — | — |
| `raitherts` | Supported | — | — |
| `rare-ice` | Supported | — | — |
| `rechiseled` | Supported | — | — |
| `resource_cracker` | Supported | — | — |
| `ribbits` | Supported | — | — |
| `rusticdelight` | Supported | — | — |
| `sandwichable` | Supported | — | — |
| `scorchful` | Supported | — | — |
| `seafarer` | Supported | — | — |
| `searedladder` | Supported | — | — |
| `seasonsextras` | Supported | — | — |
| `serene_shrubbery` | Supported | — | — |
| `snowyspirit` | Supported | — | — |
| `spawn` | Supported | — | — |
| `spider_overhaul` | Supported | — | — |
| `spring_to_life` | Supported | — | — |
| `sprout` | Supported | — | — |
| `streams` | Supported | — | — |
| `sushigocrafting` | Supported | — | — |
| `terrainslabs` | Supported | — | — |
| `terrestria` | Supported | — | — |
| `the_deep_void` | Supported | — | — |
| `traverse` | Supported | — | — |
| `upgrade_aquatic` | Supported | — | — |
| `vanillabackport` | Supported | — | — |
| `verdantvibes` | Supported | — | — |
| `vinery` | Supported | — | — |
| `waystones` | Supported | — | — |
| `wetland_whimsy` | Supported | — | — |
| `wildernature` | Supported | — | — |
| `wondrouswilds` | Supported | — | — |
| `additionaladditions` | Incomplete | — | — |
| `additionallanterns` | Incomplete | — | — |
| `additionalplacements` | Incomplete | — | — |
| `ae2` | Incomplete | — | — |
| `aether` | Incomplete | — | — |
| `aether_redux` | Incomplete | — | — |
| `alexscaves` | Incomplete | — | — |
| `alexscaves_torpedoes` | Incomplete | — | — |
| `alexsmobs` | Incomplete | — | — |
| `allthecompressed` | Incomplete | — | — |
| `alltheores` | Incomplete | — | — |
| `amendments` | Incomplete | — | — |
| `aquamirae` | Incomplete | — | — |
| `architects_palette` | Incomplete | — | — |
| `ars_elemental` | Incomplete | — | — |
| `ars_nouveau` | Incomplete | — | — |
| `beachparty` | Incomplete | — | — |
| `beautify` | Incomplete | — | — |
| `betterblockz` | Incomplete | — | — |
| `betterend` | Incomplete | — | — |
| `betternether` | Incomplete | — | — |
| `biggerreactors` | Incomplete | — | — |
| `biomesoplenty` | Incomplete | — | — |
| `biomeswevegone` | Incomplete | — | — |
| `blockbox` | Incomplete | — | — |
| `blockus` | Incomplete | — | — |
| `bluepower` | Incomplete | — | — |
| `born_in_chaos_v1` | Incomplete | — | — |
| `bosses_of_mass_destruction` | Incomplete | — | — |
| `bountifulfares` | Incomplete | — | — |
| `burnt` | Incomplete | — | — |
| `butcher` | Incomplete | — | — |
| `byg` | Incomplete | — | — |
| `candlelight` | Incomplete | — | — |
| `cataclysm` | Incomplete | — | — |
| `caverns_and_chasms` | Incomplete | — | — |
| `charm` | Incomplete | — | — |
| `chipped` | Incomplete | — | — |
| `chisel` | Incomplete | — | — |
| `cinderscapes` | Incomplete | — | — |
| `cobblemon` | Incomplete | — | — |
| `condiments` | Incomplete | — | — |
| `cqrepoured` | Incomplete | — | — |
| `createaddition` | Incomplete | — | — |
| `createcasing` | Incomplete | — | — |
| `createdeco` | Incomplete | — | — |
| `createframed` | Incomplete | — | — |
| `crystalcraft_unlimited_java` | Incomplete | — | — |
| `ddcl` | Incomplete | — | — |
| `decorative_blocks` | Incomplete | — | — |
| `deep_aether` | Incomplete | — | — |
| `deeperdarker` | Incomplete | — | — |
| `diagonalfences` | Incomplete | — | — |
| `diagonalwalls` | Incomplete | — | — |
| `diagonalwindows` | Incomplete | — | — |
| `dynamictrees` | Incomplete | — | — |
| `eidolon` | Incomplete | — | — |
| `enderio` | Incomplete | — | — |
| `etcetera` | Incomplete | — | — |
| `evilcraft` | Incomplete | — | — |
| `expandeddelight` | Incomplete | — | — |
| `extshape` | Incomplete | — | — |
| `extshape_blockus` | Incomplete | — | — |
| `farm_and_charm` | Incomplete | — | — |
| `fixedminecraft` | Incomplete | — | — |
| `flowerpatch` | Incomplete | — | — |
| `fossilslegacy` | Incomplete | — | — |
| `galosphere` | Incomplete | — | — |
| `geode_plus` | Incomplete | — | — |
| `gtceu` | Incomplete | — | — |
| `handcrafted` | Incomplete | — | — |
| `hearth_and_home` | Incomplete | — | — |
| `herbalbrews` | Incomplete | — | — |
| `hybrid_aquatic` | Incomplete | — | — |
| `hydrol` | Incomplete | — | — |
| `iceandfire` | Incomplete | — | — |
| `immersive_weathering` | Incomplete | — | — |
| `immersiveengineering` | Incomplete | — | — |
| `industrialupgrade` | Incomplete | — | — |
| `instantfeedback` | Incomplete | — | — |
| `lost_aether_content` | Incomplete | — | — |
| `malum` | Incomplete | — | — |
| `mcwbridges` | Incomplete | — | — |
| `mcwlights` | Incomplete | — | — |
| `meadow` | Incomplete | — | — |
| `megacells` | Incomplete | — | — |
| `mekanism` | Incomplete | — | — |
| `missingwilds` | Incomplete | — | — |
| `mocreatures` | Incomplete | — | — |
| `moglowstone` | Incomplete | — | — |
| `more_slabs_stairs_and_walls` | Incomplete | — | — |
| `mowziesmobs` | Incomplete | — | — |
| `mysticsbiomes` | Incomplete | — | — |
| `natura` | Incomplete | — | — |
| `natures_spirit` | Incomplete | — | — |
| `nekomasfixed` | Incomplete | — | — |
| `nomansland` | Incomplete | — | — |
| `nosiphuscustomblocks` | Incomplete | — | — |
| `oreberries` | Incomplete | — | — |
| `oritech` | Incomplete | — | — |
| `philipsruins` | Incomplete | — | — |
| `placeableitems` | Incomplete | — | — |
| `pvj` | Incomplete | — | — |
| `quark` | Incomplete | — | — |
| `regions_unexplored` | Incomplete | — | — |
| `securitycraft` | Incomplete | — | — |
| `silentgear` | Incomplete | — | — |
| `soulsweapons` | Incomplete | — | — |
| `spectrum` | Incomplete | — | — |
| `spelunkers_charm` | Incomplete | — | — |
| `spelunkery` | Incomplete | — | — |
| `supplementaries` | Incomplete | — | — |
| `suppsquared` | Incomplete | — | — |
| `tconstruct` | Incomplete | — | — |
| `techreborn` | Incomplete | — | — |
| `terraform` | Incomplete | — | — |
| `tfc` | Incomplete | — | — |
| `tfg` | Incomplete | — | — |
| `tfmg` | Incomplete | — | — |
| `theabyss` | Incomplete | — | — |
| `thermal` | Incomplete | — | — |
| `tide` | Incomplete | — | — |
| `twigs` | Incomplete | — | — |
| `verdant` | Incomplete | — | — |
| `vintagedelight` | Incomplete | — | — |
| `wilderwild` | Incomplete | — | — |
| `windswept` | Incomplete | — | — |
| `witherstormmod` | Incomplete | — | — |
| `xreliquary` | Incomplete | — | — |
| `ycpk` | Incomplete | — | — |
| `yogmod` | Incomplete | — | — |
| `yungscavebiomes` | Incomplete | — | — |

## Unsupported Mods

| Mod | iPBR | Dimension | Special effects | Reason |
|---|---|---|---|---|
| Ad Astra | Supported | Incompatible | Incompatible | Its dimension effects change the celestial bodies in a way that does not line up with the shader's |
| AstroCraft | — | Incompatible | Incompatible | Same celestial body mismatch as Ad Astra |