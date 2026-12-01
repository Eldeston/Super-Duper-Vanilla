// Fragment GL version
#version 330 compatibility

#define CLRWL_GBUFFERS
#define CLRWL_WATER
#define FRAGMENT

#include "/lib/settings.glsl"
#include "/lib/utility/common.glsl"

#include "world.glsl"
#include "/lib/dimension/worldResolver.glsl"
#include "/main/modded/clrwl_gbuffers_translucent.glsl"