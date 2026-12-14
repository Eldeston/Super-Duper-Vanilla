# Contributing to Super Duper Vanilla

These guidelines keep the shader codebase fast, readable, and consistent. Before making structural changes, read [DOCUMENTATION.md](DOCUMENTATION.md) and the relevant reference under `.docs/`.

## Basic Guidelines

* **Test before submitting**: Never open a pull request without verifying your changes in-game across relevant settings and dimensions, and running `validate-pack.mjs` from the [Shader Developer Toolkit](https://github.com/Eldeston/Shader-Developer-Toolkit/blob/main/.docs/CLI.md).
* **Performance first**: Minimize texture fetches, buffer bandwidth, and ALU cost wherever possible. Leave brief comments when an optimization or workaround is non-obvious. See [OPTIMIZATION.md](.docs/OPTIMIZATION.md) for guidelines.
* **Mod compatibility PRs**: Follow the same testing and optimization standards, keep block/entity IDs unique, and check [IPBR.md](.docs/IPBR.md) and [MODS.md](.docs/MODS.md) before adding entries to `block.properties` or `entity.properties`.

## Translation

Translations live under [`shaders/lang/`](shaders/lang/) and must follow [`en_US.lang`](shaders/lang/en_US.lang) as the source of truth.

* **Use the Translator UI or CLI**: Clone or attach [Eldeston/Shader-Developer-Toolkit](https://github.com/Eldeston/Shader-Developer-Toolkit), launch `dev-server.mjs`, and open **Translator** (with live Minecraft `§` previews, Overworld-authoritative dimension patching, and interactive Iris Menu Preview), or use `sync-lang.mjs` (`--status`, `--init <ll_CC> --apply`, `--sync <locale> --apply`, `--sync-dims <locale> --apply`, and `--check <locale>`). See the step-by-step **[Translator Guide](https://github.com/Eldeston/Shader-Developer-Toolkit/blob/main/.docs/TRANSLATING.md)**.

* **Start from the latest commit**: Base new or updated translations on the latest branch commit to avoid merge conflicts.
* **Match the `.lang` format version**: Update the header version and all keys/comments to match the current clean format version at the top of [`en_US.lang`](shaders/lang/en_US.lang) (auto-upgraded files use `.i` for incomplete and `.b` for complete with formatting/color issues until resolved).
* **Preserve Minecraft formatting codes**: Keep color and reset codes (such as `§a`, `§b`, `§c`, `§d`, `§e`, and `§r`) intact around performance warnings, notes, and credits.
* **Follow SDV tooltip color conventions**: `§a`/`§e`/`§c` mark low/medium/high performance impact only on profile-controlled settings; `§b` marks unique or crucial user-facing dependencies and caveats; `§d` marks secret or experimental settings, including wildcard-dimension settings (never call secret settings "debug" in player-facing text). Close every highlighted phrase with `§r`. The comment at the top of [`en_US.lang`](shaders/lang/en_US.lang) is the source reference.
* **Review by a fluent speaker**: Have another person fluent in the target language verify the translation before submitting.
* **Avoid duplicate work**: If someone is already updating a language, coordinate with them before opening a separate pull request.
* **Credits**: Add your name and language to [TRANSLATORS.md](TRANSLATORS.md) in the same PR.

## Format Guidelines

No spaces around parentheses or opening braces: `if(condition){`, `this = function()`.

```glsl
vec3 neverGonna(vec3 GiveYouUp){
   if(neverGonnaLetYouDown){
      return neverGonnaRunAroundAndDesertYou;
   }else if(neverGonnaMakeYouCry){
      return neverGonnaSayGoodBye;
   }

   return neverGonnaRunAroundAndDesertYou;
}
```

Use `SCREAMING_CASE` for `#define` macros only.

```glsl
#define THIS_IS_CORRECT 0.0

#define this_is_incorrect 0.0
```

Use `camelCase` for everything else (structs, functions, variables, and `const` values).

```glsl
struct thisIsCorrect{
   vec3 thisIsAlsoCorrect;
   float thisIsAlsoCorrectAsWell;
};

thisIsCorrect thisIsAlsoCorrect(vec3 THIS_IS_INCORRECT){
   const float thisIsVeryCorrect = 1.0;
   thisIsCorrect this_is_incorrect(vec3(0), thisIsVeryCorrect);
   return this_is_incorrect;
}
```

Leave a space after `//` or `/*` in comments.

```glsl
// This is a comment.
/* Explain your code here. */

/*
Is this a bird?
*/

//This is not a comment
/*BLASPHEMY!*/
```

## Credits

You may add your name (in chronological order) to [CONTRIBUTORS.md](CONTRIBUTORS.md) for code or documentation PRs, or to [TRANSLATORS.md](TRANSLATORS.md) for translation PRs.