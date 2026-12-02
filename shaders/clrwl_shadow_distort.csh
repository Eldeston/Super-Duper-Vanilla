#include "/lib/utility/common.glsl"
#include "/lib/lighting/shdDistort.glsl"

vec2 clrwl_distortShadowClipXY(vec2 vertexClipXY) {
    return getShdClipDistort(vec3(vertexClipXY, 0.0)).xy;
}

float clrwl_distortShadowClipZ(float vertexClipZ) {
    return getShdClipDistort(vec3(0.0, 0.0, vertexClipZ)).z;
}